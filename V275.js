/* DBN V275 — Opt-in commercial-aware channel surfing; all V274 features retained. */
/* DBN V242 — adjustable per-channel commercial duration and expanded advanced shuffle preview; V241 dashboard retained. */
/* DBN V228 — Safe administrator pause/resume/stop for V205.1 shuffle; all V227 dashboard features retained. */
/* DBN V205.1 — V205 hotfix: confirmed archive-and-refresh for stale unfinished shuffle targets. V205 Pomf correction and all other features retained. */
;try {
(function () {
    'use strict';
    if (window.__DBNV205PomfFix) return;
    window.__DBNV205PomfFix = true;
    var selector = '#videowrap video, #videowrap audio';
    var stats = {rewrites: 0, sourceReloads: 0, metadataLoads: 0, mediaErrors: 0, lastOriginal: null, lastReplacement: null};
    var observer;
    var watched = new WeakSet();
    var pending = new WeakMap();
    var corrected = new WeakMap();
    var root = null;
    function replacement(raw) {
        if (typeof raw !== 'string') return raw;
        // Exact host only; preserve the path, query and fragment verbatim.
        return raw.replace(/^(?:https?:)?\/\/pomf2\.lain\.la(?::443)?(?=\/f\/[^/?#])/i, 'https://pomf.lain.la');
    }
    function absolute(raw) {
        try { return new URL(raw, document.baseURI).href; } catch (_) { return ''; }
    }
    function activeURL(media) {
        return media.currentSrc || media.getAttribute('src') || '';
    }
    function isCorrectedSource(media, urls) {
        var current = activeURL(media);
        return urls && urls.indexOf(absolute(current)) !== -1;
    }
    function recordChange(original, next) {
        stats.rewrites++;
        stats.lastOriginal = original;
        stats.lastReplacement = next;
        console.info('[DBN V205] Pomf playback URL corrected:', next);
    }
    function listen(media) {
        if (watched.has(media)) return;
        watched.add(media);
        media.addEventListener('loadedmetadata', function () {
            var urls = corrected.get(media);
            var state = pending.get(media);
            if (!isCorrectedSource(media, urls)) return;
            stats.metadataLoads++;
            pending.delete(media);
            if (!state || !isCorrectedSource(media, state.urls)) return;
            // Never override a newer nonzero seek made by CyTube while loading.
            if (state.time > 0 && media.currentTime < 0.5 && (!Number.isFinite(media.duration) || state.time < media.duration)) {
                try { media.currentTime = state.time; } catch (_) {}
            }
            // Only resume if this exact resource had already been playing.
            if (state.resume && media.paused && !media.ended) {
                try { var p = media.play(); if (p && p.catch) p.catch(function () {}); } catch (_) {}
            }
        });
        media.addEventListener('error', function () {
            if (!isCorrectedSource(media, corrected.get(media))) return;
            stats.mediaErrors++;
            pending.delete(media);
            console.warn('[DBN V205] Alternate Pomf source failed; no repeated reload attempted.', media.error && media.error.code);
        });
    }
    function fix(media) {
        if (!media.isConnected || !media.matches(selector)) return;
        listen(media);
        var direct = media.getAttribute('src');
        var nodes = direct ? [media] : Array.prototype.filter.call(media.children, function (node) { return node.tagName === 'SOURCE'; });
        var changes = [];
        nodes.forEach(function (node) {
            var raw = node.getAttribute('src');
            var next = replacement(raw);
            if (raw && next !== raw) changes.push({node: node, raw: raw, next: next});
        });
        if (!changes.length) {
            var previous = corrected.get(media);
            if (previous && !nodes.some(function (node) { return previous.indexOf(absolute(node.getAttribute('src'))) !== -1; })) {
                corrected.delete(media);
                pending.delete(media);
            }
            return;
        }
        var oldCurrent = media.currentSrc;
        var sameResource = !!oldCurrent && changes.some(function (change) { return absolute(change.raw) === absolute(oldCurrent); });
        var time = (sameResource || !oldCurrent) && Number.isFinite(media.currentTime) ? media.currentTime : 0;
        var urls = changes.map(function (change) { return absolute(change.next); });
        corrected.set(media, urls);
        pending.set(media, {urls: urls, time: time, resume: sameResource && !media.paused && !media.ended});
        changes.forEach(function (change) {
            change.node.setAttribute('src', change.next);
            recordChange(change.raw, change.next);
        });
        // Native media.src changes initiate loading themselves. Existing <source>
        // children require load() to restart source selection, once per batch.
        if (!direct) { stats.sourceReloads++; media.load(); }
    }
    function scan() {
        if (!root || !root.isConnected) return;
        root.querySelectorAll('video, audio').forEach(fix);
    }
    function bindRoot() {
        var next = document.getElementById('videowrap');
        if (next === root) return;
        if (observer) observer.disconnect();
        root = next;
        if (!root) return;
        observer = new MutationObserver(scan);
        observer.observe(root, {subtree: true, childList: true, attributes: true, attributeFilter: ['src']});
        scan();
    }
    window.DBNV205PomfHealth = function () {
        return Object.assign({build: 'V205 POMF PLAYBACK FIX TEST', playerFound: !!document.getElementById('videowrap'), playerSources: Array.from(document.querySelectorAll(selector)).map(function (media) {
            return {src: media.getAttribute('src'), currentSrc: media.currentSrc, sources: Array.from(media.querySelectorAll('source[src]')).map(function (s) { return s.getAttribute('src'); }), readyState: media.readyState, paused: media.paused, currentTime: media.currentTime, error: media.error ? media.error.code : null};
        })}, stats);
    };
    // Detect player wrapper replacement, without watching attributes outside it.
    new MutationObserver(function () {
        if (!root || !root.isConnected) bindRoot();
    }).observe(document.documentElement, {childList: true, subtree: true});
    bindRoot();
    console.info('[DBN V205] Local Pomf playback correction active.');
})();
} catch (error) { console.error('[DBN V205] Pomf correction startup failed:', error); }

/* DBN V204 TEST — image readiness guard; prepend to unchanged V203. */
(function () {
    'use strict';
    if (window.__DBNV204ImageGuard) return;
    window.__DBNV204ImageGuard = true;
    var selector = '#motd .motd-banners > .column > a[href] > img';
    var attr = 'data-dbn-v204-image';
    var styleId = 'dbn-v204-image-readiness';
    var records = new WeakMap();
    var totals = {decodeFallbacks: 0, retries: 0};
    var priorityObserver = null;
    function installStyle() {
        if (document.getElementById(styleId) || !document.head) return;
        var style = document.createElement('style');
        style.id = styleId;
        style.textContent = selector + ':not([' + attr + '="ready"]):not([' + attr + '="failed"]){opacity:0!important;}';
        document.head.appendChild(style);
    }
    function key(img) {
        return [img.getAttribute('src') || '', img.getAttribute('srcset') || '', img.getAttribute('sizes') || ''].join('\n');
    }
    function current(img, record, generation) {
        return img.isConnected && records.get(img) === record && record.generation === generation && key(img) === record.key;
    }
    function mark(img, record, state) {
        record.state = state;
        img.setAttribute(attr, state);
        if ((state === 'ready' || state === 'failed') && priorityObserver) priorityObserver.unobserve(img);
    }
    function inspect(img, record) {
        if (!img.isConnected || records.get(img) !== record) return;
        if (key(img) !== record.key) { register(img); return; }
        if (!img.complete) return;
        if (!img.naturalWidth) {
            if (!img.getAttribute('src') && !img.getAttribute('srcset')) { mark(img, record, 'failed'); return; }
            if (record.retryPending) return;
            if (!record.retried && img.getAttribute('src') && !img.getAttribute('srcset')) {
                record.retried = true;
                record.retryPending = true;
                mark(img, record, 'pending');
                var generation = ++record.generation;
                setTimeout(function () {
                    if (!current(img, record, generation)) { record.retryPending = false; return; }
                    record.retryPending = false;
                    if (img.complete && img.naturalWidth) { inspect(img, record); return; }
                    totals.retries++;
                    // Retry the same URL; do not add cache-busting parameters.
                    img.setAttribute('src', img.getAttribute('src'));
                    setTimeout(function () {
                        if (current(img, record, generation)) inspect(img, record);
                    }, 1000);
                }, 1500);
                return;
            }
            // A failed asset is allowed to show its normal broken-image/alt state.
            mark(img, record, 'failed');
            return;
        }
        if (record.state === 'ready' || record.state === 'decoding') return;
        var generation = ++record.generation;
        mark(img, record, 'decoding');
        if (typeof img.decode !== 'function') { mark(img, record, 'ready'); return; }
        var selected = img.currentSrc;
        Promise.resolve().then(function () { return img.decode(); }).then(function () {
            if (!current(img, record, generation)) return;
            if (img.currentSrc !== selected) { mark(img, record, 'pending'); inspect(img, record); return; }
            if (img.complete && img.naturalWidth) mark(img, record, 'ready');
            else { mark(img, record, 'pending'); inspect(img, record); }
        }, function () {
            if (!current(img, record, generation)) return;
            mark(img, record, 'pending');
            if (img.currentSrc === selected && img.complete && img.naturalWidth) {
                totals.decodeFallbacks++;
                mark(img, record, 'ready');
            } else inspect(img, record);
        });
    }
    function register(img) {
        if (!img.matches(selector)) return;
        var source = key(img);
        var record = records.get(img);
        if (record && record.key === source) {
            // A node can be detached/reinserted while its decode promise is pending.
            if (priorityObserver && !img.complete) priorityObserver.observe(img);
            if (record.state === 'decoding' || (record.state === 'pending' && img.complete && !record.retryPending)) {
                record.generation++;
                mark(img, record, 'pending');
                inspect(img, record);
            }
            return;
        }
        if (!record) {
            img.addEventListener('load', function () {
                if (!img.matches(selector)) return;
                var r = records.get(img);
                if (!r || r.key !== key(img)) { register(img); return; }
                r.generation++;
                mark(img, r, 'pending');
                inspect(img, r);
            });
            img.addEventListener('error', function () {
                if (!img.matches(selector)) return;
                var r = records.get(img);
                if (!r || r.key !== key(img)) { register(img); return; }
                inspect(img, r);
            });
        }
        record = {key: source, generation: 0, retried: false, retryPending: false, state: 'pending'};
        records.set(img, record);
        // Reset copied readiness flags on freshly cloned carousel images.
        mark(img, record, 'pending');
        if (priorityObserver) priorityObserver.observe(img);
        inspect(img, record);
    }
    function scan(node) {
        if (node.nodeType !== 1) return;
        if (node.matches(selector)) register(node);
        if (node.querySelectorAll) node.querySelectorAll(selector).forEach(register);
    }
    function start() {
        installStyle();
        if ('IntersectionObserver' in window) {
            priorityObserver = new IntersectionObserver(function (entries) {
                entries.forEach(function (entry) {
                    var img = entry.target;
                    if (!entry.isIntersecting || !img.isConnected || img.complete) return;
                    img.setAttribute('fetchpriority', 'high');
                    if (img.loading === 'lazy') img.loading = 'eager';
                    priorityObserver.unobserve(img);
                });
            }, {rootMargin: '150px 0px', threshold: 0});
        }
        document.querySelectorAll(selector).forEach(register);
        new MutationObserver(function (mutations) {
            mutations.forEach(function (mutation) {
                if (mutation.type === 'attributes') {
                    if (mutation.target.matches(selector) && (!records.has(mutation.target) || records.get(mutation.target).key !== key(mutation.target))) register(mutation.target);
                    return;
                }
                mutation.addedNodes.forEach(scan);
                if (priorityObserver) mutation.removedNodes.forEach(function (node) {
                    if (node.nodeType !== 1 || node.isConnected) return;
                    if (node.tagName === 'IMG') priorityObserver.unobserve(node);
                    node.querySelectorAll('img').forEach(function (img) { priorityObserver.unobserve(img); });
                });
            });
        }).observe(document.body, {childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'srcset', 'sizes']});
        // Channel settings can replace injected styles; restore only our own style.
        new MutationObserver(installStyle).observe(document.head, {childList: true});
        window.DBNV204ImageHealth = function () {
            var result = {build: 'V204 IMAGE READINESS TEST', images: 0, uniqueSources: 0, ready: 0, pending: 0, decoding: 0, failed: 0, decodeFallbacks: totals.decodeFallbacks, retries: totals.retries, guardStyle: !!document.getElementById(styleId)};
            var urls = new Set();
            document.querySelectorAll(selector).forEach(function (img) {
                result.images++;
                urls.add(img.currentSrc || img.src);
                var state = img.getAttribute(attr);
                result[['ready', 'pending', 'decoding', 'failed'].indexOf(state) < 0 ? 'pending' : state]++;
            });
            result.uniqueSources = urls.size;
            return result;
        };
        console.info('[DBN V204] Banner image readiness guard active.');
    }
    // Install the guard before V203 initializes, including when MOTD arrives later.
    installStyle();
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, {once: true});
    else start();
})();

;
/* V201: independently hide and remove legacy MOTD controls, even if older code already ran. */
(function(){
    "use strict";
    if(window.__DBN_V201_MOTD_CLEANUP__) return;
    window.__DBN_V201_MOTD_CLEANUP__=true;
    var ids=["dbn-v131-authoritative-playlist-test", "dbn-v131-resume-preflight-diagnostic", "dbn-v150-storage-key-scan", "dbn-v152-saved-target-audit", "dbn-v139-program-commercial-sequence-audit", "dbn-v146-compact-read-only-metadata", "dbn-v142-read-only-server-sequence-diagnostic", "dbn-v147-read-only-execution-history", "dbn-v157-execution-journal", "dbn-protected-recovery-preview-v104", "dbn-recovery-state-diagnostic-v104", "dbn-v116-checkpoint-diagnostic-v118"];
    var labels=["DBN V134 READ-ONLY SERVER PLAYLIST TEST", "DBN V134 READ-ONLY RESUME PREFLIGHT DIAGNOSTIC", "DBN V150 READ-ONLY STORAGE-KEY SCAN", "DBN V152 READ-ONLY SAVED TARGET AUDIT", "DBN V139 READ-ONLY PROGRAM / COMMERCIAL SEQUENCE AUDIT", "DBN V146 COMPACT READ-ONLY METADATA", "DBN V145 READ-ONLY SERVER / SEQUENCE DIAGNOSTIC", "DBN V147 READ-ONLY EXECUTION HISTORY DIAGNOSTIC", "DBN V157 READ-ONLY EXECUTION JOURNAL", "DBN PROTECTED RECOVERY PREVIEW V104", "DBN RECOVERY STATE DIAGNOSTIC V104", "DBN V118 READ-ONLY V116 CHECKPOINT DIAGNOSTIC"];
    var selector=ids.map(function(id){return '#motd #'+id;}).join(',');
    function clean(){
        var motd=document.getElementById('motd');
        if(!motd)return;
        motd.querySelectorAll('button, input[type="button"], a[role="button"]').forEach(function(el){
            var label=String(el.textContent||el.value||'').replace(/\s+/g,' ').trim().toUpperCase();
            if(ids.indexOf(el.id)!==-1 || labels.indexOf(label)!==-1)el.remove();
        });
    }
    function start(){
        var style=document.createElement('style');
        style.id='dbn-v200-legacy-motd-hide';
        style.textContent=selector+'{display:none!important;}';
        (document.head||document.documentElement).appendChild(style);
        clean();
        if(window.MutationObserver){
            var observer=new MutationObserver(clean);
            observer.observe(document.body||document.documentElement,{childList:true,subtree:true});
        }
        console.info('[DBN V201] MOTD legacy control cleanup active.');
    }
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();

/* V201 — clean MOTD: legacy diagnostics relocated into collapsed private Advanced Settings. */
/* DBN All-in-One V198 — one-click shuffle with protected checkpoint handling; duplicate-aware exact-target UID recovery; opt-in automatic storage after verified success; dashboard; idle active checkpoint offload and verified automatic hydration; selectable adaptive pacing, detailed timing and replan diagnostics, verified IndexedDB archive offload and non-destructive checkpoint backup; V191 safety retained. */
/* V177 startup marker and read-only health report. */
console.info("[DBN V201] Full shared script reached startup.");
window.DBNV180Health = window.DBNV179Health = window.DBNV177Health = function () {
    return {
        build: "V179 TEST",
        motd: !!document.getElementById("motd"),
        banners: document.querySelectorAll(".motd-banners").length,
        carouselShells: document.querySelectorAll(".dbn-carousel-shell").length,
        overlays: document.querySelectorAll(".dbn-viewer-overlay-v6").length,
        scrollButton: !!document.getElementById("dbn-scroll-to-video"),
        shuffleButton: !!document.getElementById("dbn-broadcast-shuffle-button-v1"),
        rank: window.CLIENT && window.CLIENT.rank,
        playlistmove: typeof window.hasPermission === "function" ? window.hasPermission("playlistmove") : null
    };
};

/* ==========================================================
   DBN LIVE CHANNEL VIEWER COUNTS
   Doodoo Buttchump Network
   Version 29.0 - Stable Hover Marquee (No Recursive Font Callback) - Authoritative Server Viewer Count - Now Playing Titles - Isolated WebSocket Connections

   FEATURES:
   - Dedicated channel-name section
   - Separate LIVE NOW indicator
   - Dedicated viewer-count section
   - Dedicated status section
   - Prevents text overlap and clipping
   - Blood-red neon appearance
   - Responsive sizing
   - Tries all available secure sync servers
   - Moves to another server after connection failure
   - Detects newly added banners
   ========================================================== */

try {
(function () {
    "use strict";

    if (window.DBNLiveViewerCountsV21Loaded) return;
    window.DBNLiveViewerCountsV21Loaded = true;

    const CONFIG = {
        container: ".motd-banners",
        connectionTimeout: 15000
    };

    const serverCache = new Map();

    /* ======================================================
       1. STYLING
    ====================================================== */

    function addStyles() {
        if (document.getElementById("dbn-viewer-styles-v7")) return;

        const style = document.createElement("style");
        style.id = "dbn-viewer-styles-v7";

        style.textContent = `

.motd-banners a.dbn-viewer-banner-v6 {
    position: relative !important;
    display: inline-block !important;
    vertical-align: top !important;
    overflow: hidden !important;
    isolation: isolate !important;
    line-height: 0 !important;
    text-decoration: none !important;
}

.motd-banners a.dbn-viewer-banner-v6 img {
    display: block !important;
    max-width: 100% !important;
    height: auto !important;
}

.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-overlay-v6 {
    position: absolute !important;
    inset: 3% !important;
    width: 94% !important;
    height: 94% !important;
    box-sizing: border-box !important;
    min-width: 0 !important;
    min-height: 0 !important;
    max-width: 94% !important;
    max-height: 94% !important;
    z-index: 999 !important;
    display: grid !important;
    /* Readable vertical layout with natural text heights. */
    display: flex !important;
    flex-direction: column !important;
    justify-content: space-between !important;
    align-items: center !important;
    gap: 3px !important;
    justify-items: center !important;
    gap: 2px !important;
    padding: 3px 6px !important;
    overflow: hidden !important;
    background: rgba(0, 0, 0, 0.95) !important;
    border: 2px solid #ff1717 !important;
    border-radius: 5px !important;
    box-shadow:
        inset 0 0 15px rgba(255, 0, 0, 0.4),
        0 0 8px rgba(255, 0, 0, 0.95),
        0 0 20px rgba(255, 0, 0, 0.7) !important;
    opacity: 0 !important;
    visibility: hidden !important;
    transform: scale(0.96);
    transition:
        opacity 0.25s ease,
        visibility 0.25s ease,
        transform 0.25s ease !important;
    pointer-events: none !important;
    text-align: center !important;
    line-height: normal !important;
}

.motd-banners a.dbn-viewer-banner-v6:hover .dbn-viewer-overlay-v6,
.motd-banners a.dbn-viewer-banner-v6:focus-visible .dbn-viewer-overlay-v6,
.motd-banners a.dbn-viewer-banner-v6:focus-within .dbn-viewer-overlay-v6 {
    opacity: 1 !important;
    visibility: visible !important;
    transform: scale(1) !important;
}

.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-overlay-v6 > * {
    flex: 0 0 auto !important;
    min-width: 0 !important;
    min-height: 0 !important;
    max-width: 100% !important;
}

.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-overlay-v6,
.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-overlay-v6 * {
    font-family: Arial, sans-serif !important;
    box-sizing: border-box !important;
}

.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-name-v6 {
    display: flex !important;
    align-items: center !important;
    justify-content: center !important;
    width: 100% !important;
    max-width: 100% !important;
    min-width: 0 !important;
    min-height: 0 !important;
    color: #ffffff !important;
    -webkit-text-fill-color: #ffffff !important;
    font-size: clamp(8px, 1.05vw, 13px) !important;
    font-weight: 900 !important;
    letter-spacing: 0.7px !important;
    line-height: 1.1 !important;
    text-align: center !important;
    text-transform: uppercase !important;
    overflow: hidden !important;
    overflow-wrap: anywhere !important;
    word-break: break-word !important;
    text-shadow:
        0 0 4px #ffffff,
        0 0 9px #ff0000,
        0 0 17px #ff0000 !important;
}

.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-live-v6 {
    display: none;
    align-items: center !important;
    justify-content: center !important;
    gap: 5px !important;
    width: 100% !important;
    max-width: 100% !important;
    min-width: 0 !important;
    color: #ff2525 !important;
    -webkit-text-fill-color: #ff2525 !important;
    font-size: clamp(7px, 0.75vw, 9px) !important;
    font-weight: 900 !important;
    letter-spacing: 1.5px !important;
    line-height: 1.1 !important;
    text-transform: uppercase !important;
    white-space: nowrap !important;
    text-shadow:
        0 0 5px #ff0000,
        0 0 12px #ff0000 !important;
}

.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-live-dot-v6 {
    display: inline-block !important;
    width: 7px !important;
    height: 7px !important;
    min-width: 7px !important;
    min-height: 7px !important;
    flex-shrink: 0 !important;
    border-radius: 50% !important;
    background: #ff1010 !important;
    box-shadow:
        0 0 5px #ff0000,
        0 0 12px #ff0000 !important;
    animation: dbn-live-pulse-v6 1.1s infinite !important;
}

@keyframes dbn-live-pulse-v6 {
    0%, 100% {
        opacity: 1;
        transform: scale(1);
    }

    50% {
        opacity: 0.5;
        transform: scale(0.8);
    }
}

.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-count-v6 {
    display: flex !important;
    flex-direction: column !important;
    align-items: center !important;
    justify-content: center !important;
    gap: 2px !important;
    width: 100% !important;
    max-width: 100% !important;
    min-width: 0 !important;
    min-height: 0 !important;
    overflow: hidden !important;
    color: #ffffff !important;
    -webkit-text-fill-color: #ffffff !important;
    text-align: center !important;
    line-height: 1 !important;
}

.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-number-v6 {
    display: block !important;
    max-width: 100% !important;
    min-width: 0 !important;
    color: #ffffff !important;
    -webkit-text-fill-color: #ffffff !important;
    font-size: clamp(18px, 2vw, 26px) !important;
    font-weight: 900 !important;
    line-height: 1 !important;
    white-space: nowrap !important;
    overflow: hidden !important;
    text-shadow:
        0 0 5px #ffffff,
        0 0 12px #ff0000,
        0 0 22px #ff0000 !important;
}

.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-label-v6 {
    display: block !important;
    max-width: 100% !important;
    color: #ff3030 !important;
    -webkit-text-fill-color: #ff3030 !important;
    font-size: clamp(9px, 0.9vw, 11px) !important;
    font-weight: 900 !important;
    letter-spacing: 1.5px !important;
    line-height: 1.1 !important;
    text-transform: uppercase !important;
    white-space: nowrap !important;
    text-shadow:
        0 0 5px #ff0000,
        0 0 10px #ff0000 !important;
}

.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-nowplaying-v17 {
    display: flex !important;
    flex-direction: column !important;
    align-items: center !important;
    justify-content: center !important;
    gap: 2px !important;
    width: 100% !important;
    max-width: 100% !important;
    min-width: 0 !important;
    min-height: 0 !important;
    overflow: hidden !important;
    text-align: center !important;
    line-height: 1.05 !important;
}

.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-nowplaying-label-v17 {
    display: block !important;
    width: 100% !important;
    color: #ff3030 !important;
    -webkit-text-fill-color: #ff3030 !important;
    font-size: clamp(8px, 0.8vw, 10px) !important;
    font-weight: 900 !important;
    letter-spacing: 1.2px !important;
    line-height: 1 !important;
    text-shadow: 0 0 5px #ff0000, 0 0 10px #ff0000 !important;
}

.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-nowplaying-title-v17 {
    display: -webkit-box !important;
    width: 100% !important;
    max-width: 100% !important;
    min-width: 0 !important;
    color: #ffffff !important;
    -webkit-text-fill-color: #ffffff !important;
    font-size: clamp(6px, 0.7vw, 8px) !important;
    font-weight: 700 !important;
    letter-spacing: 0.2px !important;
    line-height: 1.15 !important;
    text-align: center !important;
    white-space: normal !important;
    overflow: hidden !important;
    overflow-wrap: anywhere !important;
    word-break: break-word !important;
    -webkit-line-clamp: 2 !important;
    -webkit-box-orient: vertical !important;
    text-shadow: 0 0 4px rgba(255,255,255,0.75) !important;
}

.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-nowplaying-title-v17.dbn-title-marquee {
    display: block !important;
    width: max-content !important;
    max-width: none !important;
    white-space: nowrap !important;
    overflow: visible !important;
    overflow-wrap: normal !important;
    word-break: normal !important;
    -webkit-line-clamp: unset !important;
    -webkit-box-orient: initial !important;
    animation: dbn-title-marquee-v1 var(--dbn-marquee-duration, 9s) linear infinite alternate !important;
    will-change: transform;
}

@keyframes dbn-title-marquee-v1 {
    0%, 10% { transform: translateX(0); }
    90%, 100% { transform: translateX(var(--dbn-marquee-distance, -40px)); }
}

/* DBN V7: dedicated visible now-playing title strip */
.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-overlay-v6 {
    display:flex !important; flex-direction:column !important;
    justify-content:space-evenly !important; align-items:center !important;
    gap:2px !important; padding:4px 6px !important;
}
.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-nowplaying-v17 {
    display:flex !important; flex:0 0 auto !important; flex-direction:column !important;
    width:100% !important; min-height:27px !important; max-height:32% !important;
    overflow:hidden !important; justify-content:center !important; align-items:center !important;
    gap:3px !important; padding-top:3px !important;
    border-top:1px solid rgba(255,40,40,.8) !important;
}
.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-nowplaying-label-v17 {
    display:block !important; flex:0 0 auto !important;
    font-size:clamp(9px,1vw,12px) !important; line-height:1.1 !important;
}
.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-nowplaying-title-v17 {
    display:block !important; flex:0 0 auto !important; width:100% !important;
    min-height:12px !important; color:#fff !important; -webkit-text-fill-color:#fff !important;
    font-size:clamp(9px,1vw,12px) !important; font-weight:800 !important;
    line-height:1.2 !important; text-align:center !important; white-space:nowrap !important;
    overflow:hidden !important; text-overflow:clip !important; overflow-wrap:normal !important;
    word-break:normal !important; -webkit-line-clamp:unset !important;
    -webkit-box-orient:initial !important; text-shadow:0 0 4px #fff,0 0 8px #f00 !important;
}
@media(max-width:600px) {
 .motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-nowplaying-v17 { min-height:25px !important; }
 .motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-nowplaying-title-v17 { font-size:9px !important; }
}
.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-status-v6 {
    display: block !important;
    margin-top: 0 !important;
    width: 100% !important;
    max-width: 100% !important;
    min-width: 0 !important;
    color: #ffffff !important;
    -webkit-text-fill-color: #ffffff !important;
    font-size: clamp(9px, 1vw, 12px) !important;
    font-weight: bold !important;
    letter-spacing: 0.7px !important;
    line-height: 1.1 !important;
    text-align: center !important;
    text-transform: uppercase !important;
    overflow: visible !important;
    text-overflow: clip !important;
    white-space: normal !important;
    overflow-wrap: anywhere !important;
    word-break: break-word !important;
    max-height: 3.3em !important;
    text-shadow:
        0 0 5px rgba(255,255,255,0.7) !important;
}

@media (max-width: 600px) {

    .motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-overlay-v6 {
        gap: 1px !important;
        padding: 2px 4px !important;
        border-width: 1.5px !important;
    }

    .motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-name-v6 {
        font-size: clamp(7px, 2vw, 11px) !important;
        letter-spacing: 0.3px !important;
    }

    .motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-live-v6 {
        font-size: 6px !important;
        letter-spacing: 1px !important;
    }

    .motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-live-dot-v6 {
        width: 6px !important;
        height: 6px !important;
        min-width: 6px !important;
        min-height: 6px !important;
    }

    .motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-number-v6 {
        font-size: clamp(17px, 4vw, 23px) !important;
    }

    .motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-label-v6 {
        font-size: 8px !important;
    }

    .motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-status-v6 {
        font-size: 9px !important;
    }
}

@media (prefers-reduced-motion: reduce) {

    .motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-overlay-v6 {
        transition: none !important;
    }

    .motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-live-dot-v6 {
        animation: none !important;
    }
}

`;

        document.head.appendChild(style);
    }

    /* ======================================================
       2. IDENTIFY CHANNEL
    ====================================================== */

    function getChannelName(link) {
        try {
            const rawHref = link.getAttribute("href");

            if (!rawHref) return null;

            let channel = rawHref.trim();

            const fullURL = channel.match(
                /^https?:\/\/(?:www\.)?cytu\.be\/r\/([^/?#]+)/i
            );

            if (fullURL) {
                return decodeURIComponent(fullURL[1]);
            }

            channel = channel.replace(/^\/+/, "");

            if (
                channel.includes("://") ||
                channel.startsWith("#") ||
                channel.includes("/")
            ) {
                return null;
            }

            return decodeURIComponent(channel);

        } catch (error) {
            return null;
        }
    }

    /* ======================================================
       3. CREATE OVERLAY
    ====================================================== */

    function createOverlay(link, channel) {
        if (link.dataset.dbnViewerReadyV7) return;

        link.dataset.dbnViewerReadyV7 = "true";
        link.classList.add("dbn-viewer-banner-v6");

        const overlay = document.createElement("div");
        overlay.className = "dbn-viewer-overlay-v6";

        const name = document.createElement("div");
        name.className = "dbn-viewer-name-v6";
        name.textContent = channel.replace(/-/g, " ");

        const live = document.createElement("div");
        live.className = "dbn-viewer-live-v6";

        const liveDot = document.createElement("span");
        liveDot.className = "dbn-viewer-live-dot-v6";

        const liveText = document.createElement("span");
        liveText.textContent = "LIVE NOW";

        live.append(liveDot, liveText);

        const count = document.createElement("div");
        count.className = "dbn-viewer-count-v6";

        const countNumber = document.createElement("span");
        countNumber.className = "dbn-viewer-number-v6";
        countNumber.textContent = "--";

        const countLabel = document.createElement("span");
        countLabel.className = "dbn-viewer-label-v6";
        countLabel.textContent = "VIEWERS";

        count.append(countNumber, countLabel);

        const nowPlaying = document.createElement("div");
        nowPlaying.className = "dbn-viewer-nowplaying-v17";

        const nowPlayingLabel = document.createElement("span");
        nowPlayingLabel.className = "dbn-viewer-nowplaying-label-v17";
        nowPlayingLabel.textContent = "NOW PLAYING";

        const nowPlayingTitle = document.createElement("span");
        nowPlayingTitle.className = "dbn-viewer-nowplaying-title-v17";
        const nowPlayingText = document.createElement("span");
        nowPlayingText.className = "dbn-viewer-nowplaying-text-v18";
        nowPlayingText.textContent = "Waiting for room info...";
        nowPlayingTitle.appendChild(nowPlayingText);

        nowPlaying.append(nowPlayingLabel, nowPlayingTitle);

        const status = document.createElement("div");
        status.className = "dbn-viewer-status-v6";
        status.textContent = "Hover for viewer count";

        overlay.append(name, live, count, status, nowPlaying);
        link.appendChild(overlay);

        // V14: resilient hover marquee startup.
        // Retry while the pointer remains over the banner because the overlay
        // transition, fonts, and carousel layout can settle after mouseenter.
        let marqueeAnimation = null;
        let marqueeFrame = 0;
        let marqueeTimer = 0;
        let marqueeRun = 0;
        let pointerInside = false;
        const MAX_MARQUEE_ATTEMPTS = 16;
        const MARQUEE_RETRY_DELAY = 90;

        function clearTitleMarquee() {
            if (marqueeFrame) cancelAnimationFrame(marqueeFrame);
            if (marqueeTimer) clearTimeout(marqueeTimer);
            marqueeFrame = 0;
            marqueeTimer = 0;

            if (marqueeAnimation) {
                marqueeAnimation.cancel();
                marqueeAnimation = null;
            }

            nowPlayingTitle.classList.remove("dbn-title-marquee");
            nowPlayingText.style.removeProperty("transform");
            nowPlayingText.style.removeProperty("width");
        }

        function measureFullTitleWidth() {
            return Math.ceil(nowPlayingText.getBoundingClientRect().width);
        }

        function updateTitleMarquee() {
            if (marqueeFrame) cancelAnimationFrame(marqueeFrame);
            if (marqueeTimer) clearTimeout(marqueeTimer);
            marqueeFrame = 0;
            marqueeTimer = 0;

            if (marqueeAnimation) {
                marqueeAnimation.cancel();
                marqueeAnimation = null;
            }

            const run = ++marqueeRun;
            nowPlayingText.style.removeProperty("transform");
            let attempts = 0;

            function measureAndStart() {
                if (run !== marqueeRun || !pointerInside) return;

                const available = nowPlayingTitle.clientWidth;
                if (available <= 0 || !nowPlayingText.textContent.trim()) {
                    retry();
                    return;
                }

                const fullWidth = measureFullTitleWidth();
                const overflow = fullWidth - available;

                if (overflow <= 3) {
                    nowPlayingText.style.removeProperty("transform");
                    return;
                }

                const distance = Math.ceil(overflow + 6);
                const duration = Math.max(5, Math.min(22, distance / 16));

                if (typeof nowPlayingText.animate === "function") {
                    marqueeAnimation = nowPlayingText.animate(
                        [
                            { transform: "translateX(0px)" },
                            { transform: "translateX(" + (-distance) + "px)" }
                        ],
                        {
                            duration: duration * 1000,
                            easing: "linear",
                            iterations: Infinity,
                            direction: "alternate"
                        }
                    );
                }
            }

            function retry() {
                if (run !== marqueeRun || !pointerInside) return;
                if (attempts >= MAX_MARQUEE_ATTEMPTS) return;
                attempts++;
                marqueeTimer = window.setTimeout(function () {
                    marqueeTimer = 0;
                    marqueeFrame = requestAnimationFrame(function () {
                        marqueeFrame = 0;
                        measureAndStart();
                    });
                }, MARQUEE_RETRY_DELAY);
            }

            marqueeFrame = requestAnimationFrame(function () {
                marqueeFrame = requestAnimationFrame(function () {
                    marqueeFrame = 0;
                    measureAndStart();
                });
            });
        }

        link.addEventListener("mouseenter", function () {
            pointerInside = true;
            updateTitleMarquee();
        });

        link.addEventListener("mouseleave", function () {
            pointerInside = false;
            marqueeRun++;
            clearTitleMarquee();
        });

        // Deliberately do not observe the title viewport here.
        // The marquee temporarily expands the title to max-content; observing
        // its parent can create a resize/update feedback loop in flex layouts.
        // Re-measure on the next hover instead of reacting to our own animation.
        
        const state = {
            active: false,
            socket: null,
            timer: null,
            retryTimer: null,
            generation: 0
        };

        function updateNowPlaying(media) {
            let title = "";

            if (typeof media === "string") {
                title = media;
            } else if (media && typeof media === "object") {
                if (typeof media.title === "string") {
                    title = media.title;
                } else if (media.media && typeof media.media.title === "string") {
                    title = media.media.title;
                }
            }

            title = title.trim();

            nowPlayingText.textContent = title || "Nothing playing";
            nowPlayingTitle.title = title || "Nothing playing";

            // If the media title arrives or changes while this banner is
            // already hovered, recalculate immediately instead of waiting
            // for the user to leave and hover a second time.
            if (link.matches(":hover")) {
                updateTitleMarquee();
            }
        }

        function showCount(number) {
            if (!Number.isFinite(number) || number < 0) return;

            countNumber.textContent = number;

            countLabel.textContent =
                number === 1 ? "VIEWER" : "VIEWERS";

            live.style.display = "flex";
            status.textContent = "Currently in chat";
        }

        function showStatus(message) {
            countNumber.textContent = "--";
            countLabel.textContent = "VIEWERS";

            live.style.display = "none";
            status.textContent = message;
        }

        /* ==================================================
           4. GET ALL SECURE SOCKET SERVERS
        ================================================== */

        async function getSocketServers() {
            const cached = serverCache.get(channel);

            if (cached && Date.now() - cached.time < 300000) {
                return cached.urls;
            }

            const response = await fetch(
                "/socketconfig/" +
                encodeURIComponent(channel) +
                ".json",
                { cache: "no-store" }
            );

            if (!response.ok) {
                throw new Error("Channel configuration unavailable");
            }

            const data = await response.json();

            if (!data.servers || !data.servers.length) {
                throw new Error("No sync servers found");
            }

            const urls = [
                ...new Set(
                    data.servers
                        .filter(function (server) {
                            return server.secure === true && server.url;
                        })
                        .map(function (server) {
                            return server.url;
                        })
                )
            ];

            if (!urls.length) {
                throw new Error("No secure sync servers found");
            }

            serverCache.set(channel, {
                urls: urls,
                time: Date.now()
            });

            return urls;
        }

        /* ==================================================
           5. CONNECT AND TRY SERVERS IN SEQUENCE
        ================================================== */

        async function connect() {
            if (state.active) return;

            state.active = true;
            const generation = ++state.generation;
            let round = 0;
            let connectedAtLeastOnce = false;
            let lastFailureReason = "No connection attempt completed";
            const MAX_ROUNDS = 5;
            const ROUND_DELAY = 5000;

            showStatus("Connecting...");

            if (typeof window.io !== "function") {
                state.active = false;
                showStatus("Socket client unavailable");
                return;
            }

            function isCurrent() {
                return state.active && generation === state.generation;
            }

            function scheduleNextRound() {
                if (!isCurrent()) return;

                if (round >= MAX_ROUNDS) {
                    state.active = false;
                    showStatus(
                        connectedAtLeastOnce
                            ? "Connected, but viewer count did not arrive: " + lastFailureReason
                            : "Connection unavailable: " + lastFailureReason
                    );
                    return;
                }

                showStatus("Connection lost - retrying shortly...");
                clearTimeout(state.retryTimer);

                state.retryTimer = setTimeout(function () {
                    state.retryTimer = null;
                    if (isCurrent()) runRound();
                }, ROUND_DELAY);
            }

            async function runRound() {
                if (!isCurrent()) return;

                round++;
                showStatus("Connecting - attempt " + round + " of " + MAX_ROUNDS + "...");

                let servers;

                try {
                    const response = await fetch(
                        "/socketconfig/" +
                        encodeURIComponent(channel) +
                        ".json",
                        { cache: "no-store" }
                    );

                    if (!response.ok) {
                        throw new Error("Channel configuration unavailable");
                    }

                    const data = await response.json();

                    if (!data.servers || !data.servers.length) {
                        throw new Error("No sync servers found");
                    }

                    servers = [...new Set(
                        data.servers
                            .filter(function (server) {
                                return server.secure === true && server.url;
                            })
                            .map(function (server) {
                                return server.url;
                            })
                    )];

                    if (!servers.length) {
                        throw new Error("No secure sync servers found");
                    }
                } catch (error) {
                    lastFailureReason = "channel config: " + (error && error.message ? error.message : String(error));
                    console.warn("[DBN V21] Channel config failed:", lastFailureReason);
                    if (isCurrent()) scheduleNextRound();
                    return;
                }

                if (!isCurrent()) return;

                let serverIndex = 0;

                function tryNextServer() {
                    if (!isCurrent()) return;

                    if (serverIndex >= servers.length) {
                        scheduleNextRound();
                        return;
                    }

                    const serverURL = servers[serverIndex++];
                    showStatus(
                        "Trying server " + serverIndex +
                        " of " + servers.length +
                        " (attempt " + round + "/" + MAX_ROUNDS + ")..."
                    );

                    let failed = false;
                    let receivedCount = false;

                    const socket = window.io(serverURL, {
                        // Match CyTube's documented sync-client transport.
                        transports: ["websocket"],
                        // Each banner must own its own socket. Without this,
                        // Socket.IO may multiplex same-origin connections and
                        // a banner leaving can interfere with another banner.
                        forceNew: true,
                        reconnection: false,
                        timeout: CONFIG.connectionTimeout
                    });

                    state.socket = socket;

                    function failServer(reason) {
                        if (failed || receivedCount || !isCurrent()) return;

                        lastFailureReason = reason || "server connection failed without an error message";
                        console.warn("[DBN V21] Server failed:", serverURL, lastFailureReason);
                        failed = true;
                        clearTimeout(state.timer);

                        if (state.socket === socket) {
                            state.socket = null;
                        }

                        socket.removeAllListeners();
                        socket.disconnect();

                        tryNextServer();
                    }

                    function updateCount(value) {
                        if (!isCurrent() || failed || receivedCount) return;

                        let number = null;

                        if (typeof value === "number") {
                            number = value;
                        } else if (value && typeof value.count === "number") {
                            number = value.count;
                        }

                        if (
                            number === null ||
                            !Number.isFinite(number) ||
                            number < 0
                        ) return;

                        // CyTube's usercount is the total channel.users.length.
                        // It includes unnamed/anonymous users that userlist omits.
                        // This monitor socket is itself a channel user, so remove it.
                        number = Math.max(0, number - 1);

                        receivedCount = true;
                        clearTimeout(state.timer);
                        clearTimeout(state.retryTimer);
                        state.retryTimer = null;
                        showCount(number);
                    }

                    socket.on("connect", function () {
                        if (!isCurrent() || failed) return;

                        connectedAtLeastOnce = true;
                        clearTimeout(state.timer);

                        showStatus("Connected - joining channel...");
                        socket.emit("joinChannel", { name: channel });

                        // Start a full response window AFTER the socket
                        // connects and the channel-join request is sent.
                        state.timer = setTimeout(function () {
                            if (isCurrent() && !receivedCount && !failed) {
                                failServer("viewer-count response timeout after socket connected");
                            }
                        }, CONFIG.connectionTimeout);
                    });

                    socket.on("setPermissions", function () {
                        if (!isCurrent() || failed) return;
                        showStatus("Connected - retrieving count...");
                    });

                    socket.on("changeMedia", updateNowPlaying);
                    // Only trust CyTube's server-reported total. The userlist
                    // can omit users with blank display names.
                    socket.on("usercount", updateCount);

                    socket.on("connect_error", function (error) {
                        failServer("handshake: " + (error && (error.message || error.description) ? (error.message || error.description) : "unknown connect_error"));
                    });

                    socket.on("error", function (error) {
                        failServer("socket error: " + (error && error.message ? error.message : String(error)));
                    });

                    socket.on("disconnect", function (reason) {
                        if (!receivedCount && !failed && isCurrent()) {
                            failServer("disconnect: " + (reason || "unknown reason"));
                        }
                    });

                    // Explicitly time out the CONNECT phase as well.
                    // The separate response timer starts after connect.
                    state.timer = setTimeout(function () {
                        if (isCurrent() && !receivedCount && !failed) {
                            failServer("socket connection timeout");
                        }
                    }, CONFIG.connectionTimeout);

                 }

                tryNextServer();
            }

            runRound();
        }

        /* ==================================================
           6. DISCONNECT WHEN LEAVING BANNER
        ================================================== */

        function disconnect() {
            if (
                link.matches(":hover") ||
                link.contains(document.activeElement)
            ) {
                return;
            }

            state.active = false;
            state.generation++;

            clearTimeout(state.timer);
            clearTimeout(state.retryTimer);
            state.retryTimer = null;
            if (state.socket) {
                state.socket.disconnect();
                state.socket = null;
            }
        }

        link.addEventListener("pointerenter", connect);
        link.addEventListener("pointerleave", disconnect);
        link.addEventListener("focusin", connect);

        link.addEventListener("focusout", function () {
            setTimeout(disconnect, 100);
        });
    }

    /* ======================================================
       7. SCAN BANNERS
    ====================================================== */

    function scanBanners() {
        const containers = document.querySelectorAll(
            CONFIG.container
        );

        containers.forEach(function (container) {
            const links = container.querySelectorAll("a[href]");

            links.forEach(function (link) {
                const channel = getChannelName(link);

                if (!channel) return;
                if (!link.querySelector("img")) return;

                createOverlay(link, channel);
            });
        });
    }

    /* ======================================================
       8. INITIALIZE
    ====================================================== */

    function initialize() {
        addStyles();
        scanBanners();

        const observer = new MutationObserver(function () {
            scanBanners();
        });

        observer.observe(document.body, {
            childList: true,
            subtree: true
        });

        console.log(
            "[DBN V21] Live channel viewer counts initialized."
        );
    }

    if (document.readyState === "loading") {
        document.addEventListener(
            "DOMContentLoaded",
            initialize,
            { once: true }
        );
    } else {
        initialize();
    }

})();
} catch (error) { console.error("[DBN V201] viewer overlays startup failed:", error); }


/* ==========================================================
   DBN SCROLL TO VIDEO
   Doodoo Buttchump Network
   Version 27 - Consolidated Build
   ========================================================== */
try {
(function () {
    "use strict";

    if (window.DBNScrollToVideoV27Loaded) return;
    window.DBNScrollToVideoV27Loaded = true;

    var BUTTON_ID = "dbn-scroll-to-video";
    var SECTION_ID = "dbn-scroll-to-video-v27-section";

    function findMotd() {
        var selectors = ["#motdwrap", ".motd-container", "#motd", ".motd"];
        for (var i = 0; i < selectors.length; i++) {
            var element = document.querySelector(selectors[i]);
            if (element && element.parentElement) return element;
        }
        return null;
    }

    function createButton() {
        var motd = findMotd();
        if (!motd) return false;

        var section = document.getElementById(SECTION_ID);
        if (!section) {
            section = document.createElement("div");
            section.id = SECTION_ID;
            Object.assign(section.style, {
                display: "flex",
                position: "relative",
                width: "100%",
                boxSizing: "border-box",
                justifyContent: "center",
                alignItems: "center",
                textAlign: "center",
                margin: "15px auto 21px",
                padding: "0",
                clear: "both",
                zIndex: "1"
            });
            motd.parentElement.insertBefore(section, motd);
        } else if (section.parentElement !== motd.parentElement || section.nextElementSibling !== motd) {
            motd.parentElement.insertBefore(section, motd);
        }

        var button = document.getElementById(BUTTON_ID);
        if (!button) {
            button = document.createElement("button");
            button.id = BUTTON_ID;
            button.type = "button";
            button.innerHTML = "👇 SCROLL TO VIDEO 👇";
            Object.assign(button.style, {
                display: "inline-block",
                position: "relative",
                boxSizing: "border-box",
                minWidth: "240px",
                maxWidth: "95%",
                padding: "9px 24px",
                margin: "0",
                border: "3px solid #ffffff",
                borderRadius: "9px",
                background: "linear-gradient(180deg, #ff3030 0%, #990000 100%)",
                color: "#ffffff",
                fontFamily: "'Metal Mania', cursive",
                fontSize: "22.5px",
                fontWeight: "bold",
                letterSpacing: "1px",
                textAlign: "center",
                textShadow: "2px 2px 2px #000000, 0 0 8px #ff0000",
                boxShadow: "0 5px 0 #4d0000, 0 0 14px #ff0000",
                cursor: "pointer",
                transition: "transform 0.15s ease, box-shadow 0.15s ease"
            });
            button.addEventListener("mouseenter", function () {
                button.style.transform = "translateY(-2px)";
                button.style.boxShadow = "0 7px 0 #4d0000, 0 0 22px #ff0000";
            });
            button.addEventListener("mouseleave", function () {
                button.style.transform = "translateY(0)";
                button.style.boxShadow = "0 5px 0 #4d0000, 0 0 14px #ff0000";
            });
            button.addEventListener("mousedown", function () {
                button.style.transform = "translateY(4px)";
                button.style.boxShadow = "0 1px 0 #4d0000, 0 0 12px #ff0000";
            });
            button.addEventListener("mouseup", function () {
                button.style.transform = "translateY(-2px)";
                button.style.boxShadow = "0 7px 0 #4d0000, 0 0 22px #ff0000";
            });
            button.addEventListener("click", function () {
                var video = document.querySelector("#videowrap");
                if (video) video.scrollIntoView({ behavior: "smooth", block: "center" });
            });
            section.appendChild(button);
        } else if (button.parentElement !== section) {
            section.appendChild(button);
        }
        return true;
    }

    function initialize() {
        var attempts = 0;
        var retry = setInterval(function () {
            attempts++;
            if (createButton() || attempts >= 40) clearInterval(retry);
        }, 500);
        createButton();
        window.addEventListener("resize", createButton);
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", initialize, { once: true });
    } else {
        initialize();
    }
})();
} catch (error) { console.error("[DBN V201] scroll to video startup failed:", error); }

/* ==========================================================
   DBN INFINITE BANNER CAROUSELS
   Version 7.0 - Dedicated visible title strip; pause on hover; marquee for long titles.
   Original banner links/images are retained; duplicates are
   cleaned so the viewer-count observer can initialize them.
   ========================================================== */
try {
(function () {
    "use strict";

    if (window.DBNInfiniteBannerCarouselV1Loaded) return;
    window.DBNInfiniteBannerCarouselV1Loaded = true;

    var CONFIG = {
        selector: ".motd-banners",
        speed: 35,
        gap: 16,
        cardWidth: "clamp(150px, 18vw, 230px)",
        mobileCardWidth: "72vw"
    };

    var activeCarousels = [];
    var rafId = null;
    var lastFrame = 0;
    var reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    function addCarouselStyles() {
        if (document.getElementById("dbn-infinite-carousel-styles-v1")) return;
        var style = document.createElement("style");
        style.id = "dbn-infinite-carousel-styles-v1";
        style.textContent = `
.dbn-carousel-shell {
    position: relative !important;
    width: 100% !important;
    max-width: 100% !important;
    margin: 12px auto 22px !important;
    padding: 12px 42px !important;
    box-sizing: border-box !important;
    overflow: hidden !important;
    background: rgba(0,0,0,.94) !important;
    border: 2px solid #8f0000 !important;
    border-radius: 10px !important;
    box-shadow: none !important;
}
.dbn-carousel-viewport { width:100% !important; overflow:hidden !important; position:relative !important; }
.dbn-carousel-track { display:flex !important; flex-wrap:nowrap !important; align-items:stretch !important; width:max-content !important; will-change:transform; }
.dbn-carousel-set { display:flex !important; flex:0 0 auto !important; flex-wrap:nowrap !important; align-items:stretch !important; gap:${CONFIG.gap}px !important; width:max-content !important; margin:0 !important; padding:0 ${CONFIG.gap}px 0 0 !important; }
.dbn-carousel-set > .column { display:block !important; float:none !important; flex:0 0 ${CONFIG.cardWidth} !important; width:${CONFIG.cardWidth} !important; max-width:${CONFIG.cardWidth} !important; min-width:0 !important; margin:0 !important; padding:0 !important; box-sizing:border-box !important; }
.dbn-carousel-set a[href] { display:block !important; width:100% !important; }
.dbn-carousel-set a[href] img { display:block !important; width:100% !important; max-width:100% !important; height:auto !important; }
.dbn-carousel-arrow { position:absolute !important; top:50% !important; z-index:1005 !important; transform:translateY(-50%) !important; width:32px !important; height:48px !important; padding:0 !important; border:2px solid #fff !important; border-radius:7px !important; background:linear-gradient(180deg,#ff3030,#850000) !important; color:#fff !important; font-size:25px !important; font-weight:bold !important; line-height:1 !important; text-shadow:0 0 8px #f00 !important; box-shadow:0 0 12px rgba(255,0,0,.85) !important; cursor:pointer !important; }
.dbn-carousel-arrow:hover { background:linear-gradient(180deg,#ff5555,#b00000) !important; box-shadow:0 0 18px #f00 !important; }
.dbn-carousel-arrow-prev { left:5px !important; }
.dbn-carousel-arrow-next { right:5px !important; }
.dbn-carousel-shell:hover .dbn-carousel-arrow { opacity:1 !important; }
.dbn-carousel-set[aria-hidden="true"] { pointer-events:auto !important; }
@media(max-width:600px) {
  .dbn-carousel-shell { padding:9px 34px !important; margin:9px auto 17px !important; }
  .dbn-carousel-set { gap:12px !important; padding-right:12px !important; }
  .dbn-carousel-set > .column { flex-basis:${CONFIG.mobileCardWidth} !important; width:${CONFIG.mobileCardWidth} !important; max-width:${CONFIG.mobileCardWidth} !important; }
  .dbn-carousel-arrow { width:27px !important; height:42px !important; font-size:21px !important; }
}
@media(prefers-reduced-motion:reduce) { .dbn-carousel-track { will-change:auto; } }
`;
        document.head.appendChild(style);
    }

    function removeCopiedViewerState(root) {
        var links = root.querySelectorAll("a[href]");
        links.forEach(function (link) {
            link.removeAttribute("data-dbn-viewer-ready-v7");
            link.classList.remove("dbn-viewer-banner-v6");
            link.querySelectorAll(".dbn-viewer-overlay-v6").forEach(function (overlay) {
                overlay.remove();
            });
        });
        if (root.id) root.removeAttribute("id");
        root.querySelectorAll("[id]").forEach(function (el) { el.removeAttribute("id"); });
    }

    function getColumns(container) {
        return Array.prototype.filter.call(container.children, function (child) {
            return child.classList && child.classList.contains("column") && child.querySelector("a[href] img");
        });
    }

    function makeCarousel(container) {
        if (container.dataset.dbnCarouselReady === "true") return;
        var columns = getColumns(container);
        if (columns.length < 2) return;

        container.dataset.dbnCarouselReady = "true";
        var shell = document.createElement("div");
        shell.className = "dbn-carousel-shell";
        var viewport = document.createElement("div");
        viewport.className = "dbn-carousel-viewport";
        var track = document.createElement("div");
        track.className = "dbn-carousel-track";
        var previous = document.createElement("button");
        previous.type = "button";
        previous.className = "dbn-carousel-arrow dbn-carousel-arrow-prev";
        previous.setAttribute("aria-label", "Scroll banners left");
        previous.textContent = "‹";
        var next = document.createElement("button");
        next.type = "button";
        next.className = "dbn-carousel-arrow dbn-carousel-arrow-next";
        next.setAttribute("aria-label", "Scroll banners right");
        next.textContent = "›";

        container.parentNode.insertBefore(shell, container);
        shell.appendChild(viewport);
        viewport.appendChild(track);
        track.appendChild(container);
        container.classList.add("dbn-carousel-set");

        // Two clean copies are sufficient for a seamless repeating track.
        var cloneA = container.cloneNode(true);
        var cloneB = container.cloneNode(true);
        removeCopiedViewerState(cloneA);
        removeCopiedViewerState(cloneB);
        cloneA.classList.add("dbn-carousel-set");
        cloneB.classList.add("dbn-carousel-set");
        cloneA.setAttribute("aria-hidden", "true");
        cloneB.setAttribute("aria-hidden", "true");
        track.append(cloneA, cloneB);
        shell.append(previous, next);

        var state = {
            shell: shell,
            track: track,
            firstSet: container,
            offset: 0,
            setWidth: 0,
            paused: false,
            lastTime: 0,
            // Stable automatic scrolling direction, based on visible order.
            dbnDirection: 1
        };
        activeCarousels.push(state);

        function measure() {
            state.setWidth = container.getBoundingClientRect().width;
            if (state.setWidth > 0) {
                state.offset = ((state.offset % state.setWidth) + state.setWidth) % state.setWidth;
                track.style.transform = "translate3d(" + (-state.offset) + "px,0,0)";
            }
        }

        function nudge(direction) {
            measure();
            if (!state.setWidth) return;
            var firstCard = container.querySelector(":scope > .column");
            var cardWidth = firstCard ? firstCard.getBoundingClientRect().width : 200;
            var gap = parseFloat(getComputedStyle(container).columnGap) || CONFIG.gap;
            state.offset += direction * (cardWidth + gap);
            state.offset = ((state.offset % state.setWidth) + state.setWidth) % state.setWidth;
            track.style.transform = "translate3d(" + (-state.offset) + "px,0,0)";
        }

        previous.addEventListener("click", function () { nudge(-1); });
        next.addEventListener("click", function () { nudge(1); });

        // Pause the continuous track while the user hovers or focuses this carousel.
        shell.addEventListener("mouseenter", function () { state.paused = true; });
        shell.addEventListener("mouseleave", function () { state.paused = false; });
        shell.addEventListener("focusin", function () { state.paused = true; });
        shell.addEventListener("focusout", function (event) {
            if (!shell.contains(event.relatedTarget)) state.paused = false;
        });
        measure();
        if (window.ResizeObserver) {
            var resizeObserver = new ResizeObserver(measure);
            resizeObserver.observe(container);
            resizeObserver.observe(viewport);
        } else {
            window.addEventListener("resize", measure);
        }
    }

    function frame(timestamp) {
        if (!lastFrame) lastFrame = timestamp;

        var delta = Math.min(
            (timestamp - lastFrame) / 1000,
            0.05
        );

        lastFrame = timestamp;

        if (!document.hidden) {
            activeCarousels.forEach(function (state) {
                if (state.paused || !state.setWidth) return;

                // Direction is assigned from current page order, not array index.
                // This survives CyTube dynamically replacing MOTD carousels.
                state.offset += state.dbnDirection * CONFIG.speed * delta;

                // Seamless looping in both directions.
                if (state.offset >= state.setWidth) {
                    state.offset -= state.setWidth;
                }

                if (state.offset < 0) {
                    state.offset += state.setWidth;
                }

                state.track.style.transform =
                    "translate3d(" + (-state.offset) + "px,0,0)";
            });
        }

        rafId = window.requestAnimationFrame(frame);
    }

    function scanForCarousels() {
        document.querySelectorAll(CONFIG.selector).forEach(makeCarousel);

        // Discard old carousels when CyTube replaces/reloads MOTD content.
        // Otherwise the animation array becomes out of sync with the page.
        activeCarousels = activeCarousels.filter(function (state) {
            return state.shell.isConnected;
        });

        // Use the actual top-to-bottom order of currently visible carousels:
        // 1 and 3 go right-to-left; 2 and 4 go left-to-right.
        var shells = Array.from(document.querySelectorAll(".dbn-carousel-shell"));
        activeCarousels.forEach(function (state) {
            var position = shells.indexOf(state.shell);
            if (position < 0) return;
            state.dbnDirection = (position % 2 === 0) ? 1 : -1;
        });
    }

    function initialize() {
        addCarouselStyles();
        scanForCarousels();

        // CyTube can inject MOTD content after external JavaScript loads.
        // Observe later additions so the carousel still initializes reliably.
        if (!window.DBNCarouselDomObserver) {
            window.DBNCarouselDomObserver = new MutationObserver(function () {
                scanForCarousels();
            });
            window.DBNCarouselDomObserver.observe(document.body, {
                childList: true,
                subtree: true
            });
        }

        if (rafId === null) rafId = window.requestAnimationFrame(frame);
        console.log("[DBN Carousel V55] Stable alternating carousel directions and DOM observer ready.");
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", initialize, { once: true });
    } else {
        initialize();
    }
})();
} catch (error) { console.error("[DBN V201] moving carousels startup failed:", error); }

/* ==========================================================
   DBN ALL-IN-ONE V8 - TARGETED NOW-PLAYING LAYOUT CORRECTION
   Built from the verified V7 baseline. This only changes the
   hover overlay layout; carousel, viewer socket, and scroll
   button logic remain unchanged.
   ========================================================== */
try {
(function () {
    "use strict";

    function installDBNViewerLayoutV8() {
        if (document.getElementById("dbn-viewer-layout-v8")) return;

        var style = document.createElement("style");
        style.id = "dbn-viewer-layout-v8";
        style.textContent = `
.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-overlay-v6 {
    display: grid !important;
    grid-template-columns: minmax(0, 1fr) !important;
    grid-template-rows:
        minmax(0, .9fr)
        minmax(0, .55fr)
        minmax(0, 1.2fr)
        minmax(0, .7fr)
        minmax(30px, 1.5fr) !important;
    align-content: stretch !important;
    justify-items: stretch !important;
    align-items: stretch !important;
    justify-content: stretch !important;
    gap: 1px !important;
    padding: 3px 5px !important;
    overflow: hidden !important;
}
.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-overlay-v6 > * {
    min-width: 0 !important;
    min-height: 0 !important;
    max-width: 100% !important;
    max-height: 100% !important;
    width: 100% !important;
    margin: 0 !important;
    justify-self: stretch !important;
    align-self: stretch !important;
}
.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-name-v6,
.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-live-v6,
.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-count-v6,
.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-status-v6 {
    min-height: 0 !important;
    max-height: 100% !important;
    overflow: hidden !important;
}
.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-nowplaying-v17 {
    display: flex !important;
    flex-direction: column !important;
    align-items: center !important;
    justify-content: center !important;
    align-self: stretch !important;
    width: 100% !important;
    height: 100% !important;
    min-width: 0 !important;
    min-height: 30px !important;
    max-height: 100% !important;
    box-sizing: border-box !important;
    gap: 2px !important;
    padding: 2px 1px 0 !important;
    border-top: 1px solid rgba(255, 40, 40, .85) !important;
    overflow: hidden !important;
}
.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-nowplaying-label-v17 {
    display: block !important;
    flex: 0 0 10px !important;
    width: 100% !important;
    height: 10px !important;
    min-height: 10px !important;
    max-height: 10px !important;
    margin: 0 !important;
    padding: 0 !important;
    color: #ff3030 !important;
    -webkit-text-fill-color: #ff3030 !important;
    font-size: 9px !important;
    font-weight: 900 !important;
    line-height: 10px !important;
    letter-spacing: .5px !important;
    text-align: center !important;
    white-space: nowrap !important;
    overflow: hidden !important;
}
.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-nowplaying-title-v17 {
    display: block !important;
    flex: 0 0 13px !important;
    width: 100% !important;
    height: 13px !important;
    min-height: 13px !important;
    max-height: 13px !important;
    margin: 0 !important;
    padding: 0 2px !important;
    color: #fff !important;
    -webkit-text-fill-color: #fff !important;
    font-size: 9px !important;
    font-weight: 800 !important;
    line-height: 13px !important;
    text-align: center !important;
    white-space: nowrap !important;
    overflow: hidden !important;
    text-overflow: clip !important;
    overflow-wrap: normal !important;
    word-break: normal !important;
    -webkit-line-clamp: unset !important;
    -webkit-box-orient: initial !important;
    text-shadow: 0 0 4px #fff, 0 0 8px #f00 !important;
}
.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-nowplaying-title-v17.dbn-title-marquee {
    display: block !important;
    width: max-content !important;
    max-width: none !important;
    white-space: nowrap !important;
    overflow: visible !important;
}
@media (max-width: 600px) {
    .motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-overlay-v6 {
        padding: 2px 3px !important;
    }
    .motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-nowplaying-label-v17 {
        font-size: 8px !important;
    }
    .motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-nowplaying-title-v17 {
        font-size: 8px !important;
    }
}
`;
        document.head.appendChild(style);
        console.log("[DBN All-in-One V8] Targeted viewer layout correction installed.");
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", installDBNViewerLayoutV8, { once: true });
    } else {
        installDBNViewerLayoutV8();
    }
})();
} catch (error) { console.error("[DBN V201] viewer layout startup failed:", error); }


/* ==========================================================
   DBN ALL-IN-ONE V9 - VIEWER COUNT READABILITY ADJUSTMENT
   Built from V8. Gives the viewer number and VIEWERS label
   a larger dedicated row while retaining the other features.
   ========================================================== */
try {
(function () {
    "use strict";

    function installDBNViewerCountLayoutV9() {
        if (document.getElementById("dbn-viewer-count-layout-v9")) return;

        var style = document.createElement("style");
        style.id = "dbn-viewer-count-layout-v9";
        style.textContent = `
.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-overlay-v6 {
    grid-template-rows:
        minmax(11px, .75fr)
        minmax(8px, .45fr)
        minmax(34px, 2.05fr)
        minmax(10px, .55fr)
        minmax(28px, 1.55fr) !important;
    gap: 1px !important;
    padding: 3px 5px !important;
}
.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-count-v6 {
    display: flex !important;
    flex-direction: column !important;
    justify-content: center !important;
    align-items: center !important;
    gap: 2px !important;
    min-height: 34px !important;
    height: 100% !important;
    overflow: visible !important;
}
.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-number-v6 {
    font-size: clamp(21px, 2.35vw, 30px) !important;
    line-height: 1.05 !important;
    min-height: 21px !important;
    overflow: visible !important;
}
.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-label-v6 {
    font-size: clamp(9px, 1vw, 12px) !important;
    line-height: 1.1 !important;
    letter-spacing: 1.3px !important;
}
@media (max-width: 600px) {
    .motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-overlay-v6 {
        grid-template-rows:
            minmax(10px, .7fr)
            minmax(7px, .4fr)
            minmax(31px, 2fr)
            minmax(9px, .5fr)
            minmax(26px, 1.5fr) !important;
        padding: 2px 3px !important;
    }
    .motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-count-v6 {
        min-height: 31px !important;
    }
    .motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-number-v6 {
        font-size: clamp(19px, 4.5vw, 26px) !important;
    }
    .motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-label-v6 {
        font-size: 8px !important;
        letter-spacing: 1px !important;
    }
}
`;
        document.head.appendChild(style);
        console.log("[DBN All-in-One V9] Viewer count readability adjustment installed.");
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", installDBNViewerCountLayoutV9, { once: true });
    } else {
        installDBNViewerCountLayoutV9();
    }
})();
} catch (error) { console.error("[DBN V201] viewer count layout startup failed:", error); }


/* ==========================================================
   DBN ALL-IN-ONE V10 - VIEWER NUMBER POSITION/SIZE TUNING
   Based on V9. Slightly raises and reduces the viewer number
   while preserving the dedicated count row and text spacing.
   ========================================================== */
try {
(function () {
    "use strict";

    function installDBNViewerNumberTuningV10() {
        if (document.getElementById("dbn-viewer-number-tuning-v10")) return;

        var style = document.createElement("style");
        style.id = "dbn-viewer-number-tuning-v10";
        style.textContent = `
.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-count-v6 {
    gap: 3px !important;
}
.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-number-v6 {
    font-size: clamp(19px, 2.1vw, 27px) !important;
    line-height: 1.05 !important;
    transform: translateY(-2px) !important;
}
.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-label-v6 {
    margin-top: 1px !important;
}
@media (max-width: 600px) {
    .motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-count-v6 {
        gap: 3px !important;
    }
    .motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-number-v6 {
        font-size: clamp(18px, 4.1vw, 23px) !important;
        transform: translateY(-1px) !important;
    }
}
`;
        document.head.appendChild(style);
        console.log("[DBN All-in-One V10] Viewer number position and size tuning installed.");
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", installDBNViewerNumberTuningV10, { once: true });
    } else {
        installDBNViewerNumberTuningV10();
    }
})();
} catch (error) { console.error("[DBN V201] viewer number tuning startup failed:", error); }


/* ==========================================================
   DBN ALL-IN-ONE V11 - FIRST-HOVER TITLE MARQUEE FIX
   Recalculates marquee when the media title is populated or
   updated during the first hover. All V10 features retained.
   ========================================================== */
try {
(function () {
    "use strict";
    console.log("[DBN All-in-One V11] First-hover title marquee fix loaded.");
})();
} catch (error) { console.error("[DBN V201] first hover startup failed:", error); }

/* ==========================================================
   DBN V18 - INNER-TEXT NOW-PLAYING MARQUEE
   Keeps the title viewport fixed while only the inner text moves.
   ========================================================== */
try {
(function () {
    "use strict";
    if (document.getElementById("dbn-nowplaying-inner-marquee-v18")) return;
    var style = document.createElement("style");
    style.id = "dbn-nowplaying-inner-marquee-v18";
    style.textContent = `
.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-nowplaying-title-v17 {
    display: block !important;
    position: relative !important;
    flex: 0 0 13px !important;
    width: 100% !important;
    height: 13px !important;
    min-height: 13px !important;
    max-height: 13px !important;
    overflow: hidden !important;
    white-space: nowrap !important;
    text-align: center !important;
    text-overflow: clip !important;
}
.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-nowplaying-text-v18 {
    display: inline-block !important;
    position: relative !important;
    width: max-content !important;
    max-width: none !important;
    white-space: nowrap !important;
    transform: translateX(0);
    will-change: transform;
}
`;
    document.head.appendChild(style);
    console.log("[DBN Now Playing V18] Inner-text marquee layout installed.");
})();
} catch (error) { console.error("[DBN V201] inner marquee startup failed:", error); }




/* ==========================================================
   DBN V21 - CLEAN CHANNEL-NAME HOVER MARQUEE
   One delegated hover handler; no stacked V16/V17/V19/V20 patches.
   Existing V18 video-title marquee is preserved.
   ========================================================== */
try {
(function () {
    "use strict";
    if (window.DBNChannelNameMarqueeV21Loaded) return;
    window.DBNChannelNameMarqueeV21Loaded = true;

    var animations = new WeakMap();
    var currentBanner = null;

    var style = document.createElement("style");
    style.id = "dbn-channel-name-clean-v21";
    style.textContent = `
.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-name-v6 {
    display: flex !important;
    align-items: center !important;
    justify-content: center !important;
    width: 100% !important;
    max-width: 100% !important;
    min-width: 0 !important;
    min-height: 0 !important;
    max-height: 100% !important;
    box-sizing: border-box !important;
    padding: 2px 3px !important;
    overflow: hidden !important;
    white-space: nowrap !important;
    overflow-wrap: normal !important;
    word-break: normal !important;
    scrollbar-width: none !important;
    cursor: default !important;
}
.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-name-v6.dbn-channel-name-overflow-v22 {
    justify-content: flex-start !important;
}
.motd-banners a.dbn-viewer-banner-v6 .dbn-viewer-name-v6 > .dbn-channel-name-text-v21 {
    display: inline-block !important;
    flex: 0 0 auto !important;
    width: max-content !important;
    max-width: none !important;
    white-space: nowrap !important;
    overflow: visible !important;
    text-align: left !important;
    transform: translateX(0);
    will-change: transform;
}
`;
    document.head.appendChild(style);

    function getName(banner) {
        var name = banner && banner.querySelector(".dbn-viewer-name-v6");
        if (!name) return null;

        var text = name.querySelector(":scope > .dbn-channel-name-text-v21");
        if (!text) {
            text = document.createElement("span");
            text.className = "dbn-channel-name-text-v21";
            text.textContent = name.textContent || "";
            name.textContent = "";
            name.appendChild(text);
        }
        return { name: name, text: text };
    }

    function stop(banner) {
        if (!banner) return;
        var parts = getName(banner);
        var animation = parts && animations.get(parts.text);
        if (animation) {
            animation.cancel();
            animations.delete(parts.text);
        }
        if (parts) {
            parts.text.style.transform = "translateX(0px)";
            parts.name.classList.remove("dbn-channel-name-overflow-v22");
        }
        if (currentBanner === banner) currentBanner = null;
    }

    function start(banner) {
        var parts = getName(banner);
        if (!parts) return;

        stop(banner);
        requestAnimationFrame(function () {
            requestAnimationFrame(function () {
                if (!banner.isConnected) return;

                var name = parts.name;
                var text = parts.text;
                var css = getComputedStyle(name);
                var pad = (parseFloat(css.paddingLeft) || 0) +
                          (parseFloat(css.paddingRight) || 0);
                var available = name.clientWidth - pad;
                var fullWidth = Math.ceil(text.getBoundingClientRect().width);
                var overflow = fullWidth - available;

                if (available <= 0 || overflow <= 3) {
                    name.classList.remove("dbn-channel-name-overflow-v22");
                    text.style.transform = "translateX(0px)";
                    return;
                }

                // Left-align the overflowing flex child before animating.
                // Otherwise justify-content:center offsets its starting edge
                // by half the overflow and clips the first character.
                name.classList.add("dbn-channel-name-overflow-v22");
                var distance = Math.ceil(overflow + 4);
                var duration = Math.max(5000, Math.min(18000, 4500 + distance * 35));
                var animation = text.animate(
                    [
                        { transform: "translateX(" + (-distance) + "px)" },
                        { transform: "translateX(0px)" }
                    ],
                    {
                        duration: duration,
                        iterations: Infinity,
                        direction: "alternate",
                        easing: "linear",
                        delay: 250
                    }
                );
                animations.set(text, animation);
                currentBanner = banner;
            });
        });
    }

    function findBanner(target) {
        return target && target.closest
            ? target.closest(".motd-banners a.dbn-viewer-banner-v6")
            : null;
    }

    document.addEventListener("pointerover", function (event) {
        var banner = findBanner(event.target);
        if (!banner) return;
        var from = event.relatedTarget;
        if (from && banner.contains(from)) return;
        if (currentBanner && currentBanner !== banner) stop(currentBanner);
        start(banner);
    }, true);

    document.addEventListener("pointerout", function (event) {
        var banner = findBanner(event.target);
        if (!banner) return;
        var to = event.relatedTarget;
        if (to && banner.contains(to)) return;
        stop(banner);
    }, true);

    document.addEventListener("focusin", function (event) {
        var banner = findBanner(event.target);
        if (banner) start(banner);
    }, true);

    document.addEventListener("focusout", function (event) {
        var banner = findBanner(event.target);
        if (!banner) return;
        var to = event.relatedTarget;
        if (to && banner.contains(to)) return;
        stop(banner);
    }, true);

    window.addEventListener("resize", function () {
        if (currentBanner) start(currentBanner);
    }, { passive: true });

    console.log("[DBN Channel Name V21] Clean delegated hover marquee ready.");
})();
} catch (error) { console.error("[DBN V201] channel name marquee startup failed:", error); }


/* ==========================================================
   DBN V23 - REMOVE RED VERTICAL CAROUSEL CARD SEPARATOR
   Keeps the outer carousel frame and banner artwork intact.
========================================================== */
try {
(function () {
    "use strict";
    if (document.getElementById("dbn-carousel-no-red-separator-v23")) return;
    var style = document.createElement("style");
    style.id = "dbn-carousel-no-red-separator-v23";
    style.textContent = `
        .dbn-carousel-shell .dbn-carousel-set > .column + .column,
        .dbn-carousel-shell .dbn-carousel-set > .column {
            border-left: 0 !important;
            border-right: 0 !important;
        }
        .dbn-carousel-shell .dbn-carousel-set > .column + .column::before,
        .dbn-carousel-shell .dbn-carousel-set > .column + .column::after {
            content: none !important;
            display: none !important;
            border: 0 !important;
            box-shadow: none !important;
            background: none !important;
        }
        .dbn-carousel-shell .dbn-carousel-set > .column + .column > a {
            border-left: 0 !important;
        }
    `;
    document.head.appendChild(style);
})();
} catch (error) { console.error("[DBN V201] separator reset startup failed:", error); }


/* ==========================================================
   DBN V24 - REMOVE VERTICAL DIVIDER FROM CAROUSEL CARD WRAPPERS
   Scoped to the banner-card structure; preserves overlay borders
   and the outer carousel frame.
========================================================== */
try {
(function () {
    "use strict";
    if (document.getElementById("dbn-carousel-card-divider-reset-v24")) return;
    var style = document.createElement("style");
    style.id = "dbn-carousel-card-divider-reset-v24";
    style.textContent = `
        .dbn-carousel-shell .dbn-carousel-set > .column,
        .dbn-carousel-shell .dbn-carousel-set > .column + .column,
        .dbn-carousel-shell .dbn-carousel-set > .column > a,
        .dbn-carousel-shell .dbn-carousel-set > .column + .column > a,
        .dbn-carousel-shell .dbn-carousel-set > .column > a > img,
        .dbn-carousel-shell .dbn-carousel-set > .column + .column > a > img {
            border-left: 0 !important;
            border-right: 0 !important;
            outline: 0 !important;
        }
        .dbn-carousel-shell .dbn-carousel-set > .column::before,
        .dbn-carousel-shell .dbn-carousel-set > .column::after,
        .dbn-carousel-shell .dbn-carousel-set > .column + .column::before,
        .dbn-carousel-shell .dbn-carousel-set > .column + .column::after,        .dbn-carousel-shell .dbn-carousel-set > .column > a::before,
        .dbn-carousel-shell .dbn-carousel-set > .column > a::after,
        .dbn-carousel-shell .dbn-carousel-set > .column + .column > a::before,
        .dbn-carousel-shell .dbn-carousel-set > .column + .column > a::after {
            content: none !important;
            display: none !important;
            border: 0 !important;
            outline: 0 !important;
            box-shadow: none !important;
            background: transparent !important;
        }
    `;
    document.head.appendChild(style);
})();
} catch (error) { console.error("[DBN V201] divider reset startup failed:", error); }


/* ==========================================================
   DBN V25 - REMOVE CARD EDGE SHADOW / BORDER SEPARATOR
   Restricts reset to carousel card wrappers, links and images.
   Does not affect the carousel shell or viewer overlay.
========================================================== */
try {
(function () {
    "use strict";
    if (document.getElementById("dbn-carousel-card-edge-reset-v25")) return;
    var style = document.createElement("style");
    style.id = "dbn-carousel-card-edge-reset-v25";
    style.textContent = `
        .dbn-carousel-shell .dbn-carousel-set > .column,
        .dbn-carousel-shell .dbn-carousel-set > .column > a,
        .dbn-carousel-shell .dbn-carousel-set > .column > a > img {
            border: 0 !important;
            outline: 0 !important;
            box-shadow: none !important;
        }
    `;
    document.head.appendChild(style);
})();
} catch (error) { console.error("[DBN V201] edge reset startup failed:", error); }


/* ==========================================================
   DBN V26 - REMOVE MOVING CAROUSEL-SET START DIVIDER
   V23-V25 targeted the cards inside each set, but not the
   .dbn-carousel-set wrapper itself. This targets only that
   moving wrapper and its pseudo-elements; banner overlays
   and the outer carousel frame remain untouched.
========================================================== */
try {
(function () {
    "use strict";
    if (document.getElementById("dbn-carousel-set-start-reset-v26")) return;
    var style = document.createElement("style");
    style.id = "dbn-carousel-set-start-reset-v26";
    style.textContent = `
        .dbn-carousel-shell .dbn-carousel-track > .dbn-carousel-set {
            border-left: 0 !important;
            border-right: 0 !important;
            outline: 0 !important;
            box-shadow: none !important;
        }
        .dbn-carousel-shell .dbn-carousel-track > .dbn-carousel-set::before,
        .dbn-carousel-shell .dbn-carousel-track > .dbn-carousel-set::after {
            content: none !important;
            display: none !important;
            border: 0 !important;
            outline: 0 !important;
            box-shadow: none !important;
            background: transparent !important;
        }
    `;
    document.head.appendChild(style);
})();
} catch (error) { console.error("[DBN V201] set divider reset startup failed:", error); }


/* DBN V27 - RESTORE THE NORMAL GAP AT EACH REPEATING SET SEAM.
   Right padding is included in the set's measured width, so the
   infinite-loop offset stays synchronized with the visible gap. */


/* DBN V28 - REMOVE RED SHADOW AROUND CAROUSEL FRAME.
   The red frame border and rounded corners remain intact. */



/* ==========================================================
   DBN V29 - RESTORE OUTER RED GLOW; REMOVE BOTTOM FRAME EDGE
   Preserves the top and side borders, carousel spacing, and
   all existing banner/hover behavior.
========================================================== */
try {
(function () {
    "use strict";
    if (document.getElementById("dbn-carousel-frame-fix-v29")) return;

    var style = document.createElement("style");
    style.id = "dbn-carousel-frame-fix-v29";
    style.textContent = `
        .dbn-carousel-shell {
            border-bottom: 0 !important;
            box-shadow:
                inset 0 0 18px rgba(255,0,0,.20),
                0 0 10px rgba(255,0,0,.75),
                0 0 24px rgba(255,0,0,.35) !important;
        }
    `;
    document.head.appendChild(style);
})();
} catch (error) { console.error("[DBN V201] frame fix startup failed:", error); }



/* ==========================================================
   DBN V30 - REMOVE BOTTOM EDGE FROM MOVING CAROUSEL SETS
   The remaining line follows the moving banner sets, not the
   stationary outer shell. V26 had reset only left/right edges.
   Preserve V29's restored outer glow and shell border.
========================================================== */
try {
(function () {
    "use strict";
    if (document.getElementById("dbn-carousel-moving-set-bottom-reset-v30")) return;

    var style = document.createElement("style");
    style.id = "dbn-carousel-moving-set-bottom-reset-v30";
    style.textContent = `
        .dbn-carousel-shell .dbn-carousel-track > .dbn-carousel-set {
            border-bottom: 0 !important;
            box-shadow: none !important;
            outline: 0 !important;
        }
        .dbn-carousel-shell .dbn-carousel-track > .dbn-carousel-set::before,
        .dbn-carousel-shell .dbn-carousel-track > .dbn-carousel-set::after {
            border-bottom: 0 !important;
            box-shadow: none !important;
            outline: 0 !important;
        }
    `;
    document.head.appendChild(style);
})();
} catch (error) { console.error("[DBN V201] bottom reset startup failed:", error); }


/* ==========================================================
   DBN V35 - MOTD CHANNEL COUNTS
   Accounts for carousel initialization moving .motd-banners
   inside .dbn-carousel-shell. Built from working V30.
========================================================== */
try {
(function () {
    "use strict";

    if (window.DBNMotdSectionCountsV35Loaded) return;
    window.DBNMotdSectionCountsV35Loaded = true;

    function installStyles() {
        if (document.getElementById("dbn-motd-section-counts-v35-style")) return;
        var style = document.createElement("style");
        style.id = "dbn-motd-section-counts-v35-style";
        style.textContent = `
            .dbn-motd-section-count-v35 {
                display:block !important;
                width:fit-content !important;
                max-width:100% !important;
                margin:5px auto 10px !important;
                padding:3px 13px 4px !important;
                box-sizing:border-box !important;
                border:1px solid rgba(190,0,0,.9) !important;
                border-radius:5px !important;
                background:rgba(0,0,0,.88) !important;
                color:#ff3030 !important;
                font-family:inherit !important;
                font-size:12px !important;
                font-weight:900 !important;
                letter-spacing:2px !important;
                line-height:1.35 !important;
                text-align:center !important;
                text-transform:uppercase !important;
                text-shadow:0 0 4px #f00,0 0 9px rgba(255,0,0,.9) !important;
                box-shadow:0 0 7px rgba(255,0,0,.45),inset 0 0 7px rgba(255,0,0,.12) !important;
                pointer-events:none !important;
            }
            @media(max-width:600px) {
                .dbn-motd-section-count-v35 {
                    margin:4px auto 8px !important;
                    padding:2px 10px 3px !important;
                    font-size:10px !important;
                    letter-spacing:1.5px !important;
                }
            }
        `;
        document.head.appendChild(style);
    }

    function findBannerContainer(heading) {
        var node = heading.nextElementSibling;
        while (node) {
            if (node.matches && node.matches(".movies-heading")) return null;

            if (node.matches && node.matches(".motd-banners")) return node;

            // The carousel wraps the original .motd-banners element in
            // .dbn-carousel-shell, so look inside each following sibling.
            if (node.querySelector) {
                var nested = node.querySelector(".motd-banners");
                if (nested) return nested;
            }
            node = node.nextElementSibling;
        }
        return null;
    }

    function countCards(container) {
        // Count only original direct-child banner cards, never carousel clones.
        var cards = container.children;
        var count = 0;
        for (var i = 0; i < cards.length; i++) {
            var card = cards[i];
            if (card.classList && card.classList.contains("column") &&
                card.querySelector("a[href] img")) count++;
        }
        return count;
    }

    function updateCounts() {
        var headings = document.querySelectorAll(".movies-heading");
        for (var i = 0; i < headings.length; i++) {
            var heading = headings[i];
            var container = findBannerContainer(heading);
            if (!container) continue;

            var count = countCards(container);
            var badge = heading.nextElementSibling;
            if (!badge || !badge.classList ||
                !badge.classList.contains("dbn-motd-section-count-v35")) {
                badge = document.createElement("div");
                badge.className = "dbn-motd-section-count-v35";
                heading.parentNode.insertBefore(badge, heading.nextSibling);
            }

            var label = count + (count === 1 ? " CHANNEL" : " CHANNELS");
            if (badge.textContent !== label) {
                badge.textContent = label;
                badge.setAttribute("aria-label", count + " channels in this section");
            }
        }
    }

    function initialize() {
        installStyles();
        updateCounts();

        if (!window.DBNMotdSectionCountsV35Observer) {
            var queued = false;
            window.DBNMotdSectionCountsV35Observer = new MutationObserver(function () {
                if (queued) return;
                queued = true;
                window.requestAnimationFrame(function () {
                    queued = false;
                    updateCounts();
                });
            });
            window.DBNMotdSectionCountsV35Observer.observe(document.body, {
                childList:true,
                subtree:true
            });
        }
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", initialize, { once:true });
    } else {
        initialize();
    }
})();
} catch (error) { console.error("[DBN V201] section counts startup failed:", error); }


/* ==========================================================
   DBN V36 - TIGHTEN CHANNEL COUNTER TO CAROUSEL SPACING
   Removes the original line break immediately after each
   injected counter and reduces the carousel's top margin.
   All V35 behavior remains unchanged.
========================================================== */
try {
(function () {
    "use strict";
    if (document.getElementById("dbn-counter-carousel-spacing-v36")) return;

    var style = document.createElement("style");
    style.id = "dbn-counter-carousel-spacing-v36";
    style.textContent = `
        .dbn-motd-section-count-v35 {
            margin-bottom: 3px !important;
        }
        .dbn-motd-section-count-v35 + br {
            display: none !important;
        }
        .dbn-carousel-shell {
            margin-top: 4px !important;
        }
    `;
    document.head.appendChild(style);
})();
} catch (error) { console.error("[DBN V201] counter spacing startup failed:", error); }

/* ==========================================================
   DBN NETWORK CHANNEL SEARCH — MOTD MODULE V4 (EDITABLE 97-CHANNEL TAG CATALOG)
   Embedded in DBN All-in-One V55; replaces the V44 search module.
   The existing viewer counts, carousels and MOTD stay intact.

   - Searches channel names, URL slugs, and descriptive tags.
   - Every existing channel automatically gets 7+ meaningful tags.
   - Additional channels receive category- and title-based tags.
   - Builds a prominent search interface inside #motd.
   - Discovers all channel banners on the page (no extra API).
   - Leaves navbar search, MOTD HTML and CSS untouched.
========================================================== */
try {
(function () {
    'use strict';

    if (window.DBNMotdNetworkSearchV4Loaded) return;
    window.DBNMotdNetworkSearchV4Loaded = true;

    var ROOT_ID = 'dbn-network-search-v4';
    var STYLE_ID = 'dbn-network-search-v4-css';
    var input = null;
    var results = null;
    var counter = null;
    var status = null;
    var channels = [];
    var refreshTimer = null;
    var MAX_RESULTS = 36;

    /* ======================================================
       CURATED TAGS FOR EVERY CURRENT DBN MOTD CHANNEL (97)
       Each entry is keyed by its normalized /r/ channel slug.
       This metadata is automatically applied to MOTD banners;
       visitors never need to add tags or edit the MOTD.
       Each channel has at least seven individually relevant tags.
    ====================================================== */
    /* Search tags imported from DBN-97-Channel-Tag-Editor.ods on November 12, 2026. */
    var CHANNEL_TAGS = {
    "non stop action": [
        "action movies",
        "adventure",
        "stunts",
        "explosions",
        "fight scenes",
        "thrillers",
        "high octane",
        "blockbusters"
    ],
    "24 7 comedy": [
        "comedy movies",
        "funny",
        "humor",
        "laughs",
        "comedies",
        "funny films",
        "parody",
        "entertainment"
    ],
    "gore and more": [
        "horror",
        "gore",
        "splatter",
        "blood",
        "extreme horror",
        "cult horror",
        "graphic movies",
        "exploitation"
    ],
    "ed wood": [
        "cult cinema",
        "b movies",
        "camp",
        "low budget",
        "classic horror",
        "vintage movies",
        "so bad its good",
        "filmmakers"
    ],
    "so bad they are good": [
        "bad movies",
        "cult classics",
        "campy films",
        "b movies",
        "trash cinema",
        "cheesy movies",
        "so bad its good",
        "comedy"
    ],
    "theasylummovies": [
        "the asylum",
        "mockbusters",
        "b movies",
        "low budget",
        "disaster movies",
        "cult cinema",
        "monster movies",
        "action"
    ],
    "the breenverse": [
        "neil breen",
        "cult movies",
        "independent cinema",
        "so bad its good",
        "surreal",
        "outsider art",
        "b movies",
        "camp"
    ],
    "joe bob briggs": [
        "horror",
        "drive in movies",
        "b movies",
        "cult cinema",
        "movie host",
        "horror commentary",
        "camp",
        "exploitation"
    ],
    "hammer horror": [
        "horror",
        "gothic horror",
        "classic monsters",
        "vampires",
        "dracula",
        "british horror",
        "retro movies",
        "hammer films"
    ],
    "slashertv": [
        "horror",
        "slasher movies",
        "scary",
        "serial killers",
        "suspense",
        "gore",
        "thriller",
        "stalker films"
    ],
    "kaiju central": [
        "kaiju",
        "giant monsters",
        "godzilla",
        "japanese cinema",
        "creature features",
        "science fiction",
        "monster movies",
        "tokusatsu"
    ],
    "troma entertainment": [
        "troma",
        "cult movies",
        "exploitation",
        "horror comedy",
        "low budget",
        "b movies",
        "toxic avenger",
        "camp"
    ],
    "sanford and son": [
        "sitcom",
        "classic tv",
        "comedy",
        "1970s",
        "redd foxx",
        "family humor",
        "retro television"
    ],
    "reno 911": [
        "comedy",
        "mockumentary",
        "police parody",
        "improv",
        "sketch comedy",
        "sitcom",
        "comedy central"
    ],
    "the sopranos": [
        "mafia",
        "crime drama",
        "gangsters",
        "mob",
        "hbo",
        "organized crime",
        "tony soprano",
        "drama"
    ],
    "workaholics": [
        "workplace comedy",
        "sitcom",
        "comedy central",
        "slacker humor",
        "office comedy",
        "adult comedy",
        "friends"
    ],
    "sketch comedy": [
        "sketch comedy",
        "funny",
        "parody",
        "satire",
        "comedy sketches",
        "improvisation",
        "humor"
    ],
    "back when mtv was cool": [
        "mtv",
        "music videos",
        "retro television",
        "nostalgia",
        "1980s",
        "1990s",
        "music television",
        "classic mtv"
    ],
    "the whitest kids u know": [
        "sketch comedy",
        "wkuk",
        "alternative comedy",
        "parody",
        "satire",
        "funny",
        "comedy troupe"
    ],
    "columbotv": [
        "detective",
        "crime mystery",
        "police procedural",
        "investigation",
        "classic tv",
        "peter falk",
        "whodunit"
    ],
    "30 rock": [
        "sitcom",
        "workplace comedy",
        "tina fey",
        "satire",
        "nbc",
        "television industry",
        "funny"
    ],
    "classic trailer park boys": [
        "trailer park boys",
        "canadian comedy",
        "mockumentary",
        "sitcom",
        "cult tv",
        "bubbles",
        "trailer park"
    ],
    "classic nickelodeon": [
        "nickelodeon",
        "retro kids tv",
        "1990s",
        "nostalgia",
        "classic shows",
        "nick at nite",
        "family tv"
    ],
    "saturdaymorningcartoonschannel": [
        "cartoons",
        "saturday morning",
        "animation",
        "retro kids tv",
        "nostalgia",
        "classic cartoons",
        "family"
    ],
    "classic tv": [
        "classic television",
        "retro tv",
        "vintage shows",
        "nostalgia",
        "oldies",
        "reruns",
        "television classics",
        "1960s",
        "1960’s",
        "60s",
        "60’s"
    ],
    "classic tv 2": [
        "classic television",
        "retro tv",
        "vintage shows",
        "nostalgia",
        "oldies",
        "reruns",
        "television classics",
        "1970s",
        "1970’s",
        "70s",
        "70’s"
    ],
    "classic tv 3": [
        "classic television",
        "retro tv",
        "vintage shows",
        "nostalgia",
        "oldies",
        "reruns",
        "television classics",
        "1980s",
        "1980’s",
        "80s",
        "90’s"
    ],
    "best of snl": [
        "saturday night live",
        "snl",
        "sketch comedy",
        "late night",
        "parody",
        "celebrity impressions",
        "comedy"
    ],
    "tales from the crypt": [
        "horror",
        "anthology",
        "crypt keeper",
        "scary stories",
        "supernatural",
        "dark comedy",
        "thriller"
    ],
    "the muppets": [
        "muppets",
        "jim henson",
        "puppets",
        "family entertainment",
        "variety show",
        "comedy",
        "classic television"
    ],
    "nothing but commercials": [
        "tv commercials",
        "advertising",
        "vintage ads",
        "retro nostalgia",
        "classic commercials",
        "television history",
        "commercial breaks"
    ],
    "its always sunny": [
        "its always sunny in philadelphia",
        "dark comedy",
        "sitcom",
        "satire",
        "philadelphia",
        "adult humor",
        "the gang"
    ],
    "trailer park boys channel": [
        "trailer park boys",
        "canadian comedy",
        "mockumentary",
        "sitcom",
        "bubbles",
        "trailer park",
        "cult comedy"
    ],
    "malcolm in the middle": [
        "sitcom",
        "family comedy",
        "dysfunctional family",
        "2000s tv",
        "fox",
        "coming of age",
        "funny"
    ],
    "the office": [
        "workplace comedy",
        "mockumentary",
        "sitcom",
        "michael scott",
        "dunder mifflin",
        "office humor",
        "comedy"
    ],
    "married with children": [
        "sitcom",
        "al bundy",
        "classic comedy",
        "dysfunctional family",
        "retro tv",
        "1980s",
        "1990s"
    ],
    "twilight zone": [
        "sci fi",
        "anthology",
        "mystery",
        "supernatural",
        "classic television",
        "speculative fiction",
        "suspense"
    ],
    "arrested development": [
        "sitcom",
        "bluth family",
        "satire",
        "dysfunctional family",
        "comedy",
        "cult tv",
        "funny"
    ],
    "fox kids channel": [
        "fox kids",
        "1990s cartoons",
        "animation",
        "kids television",
        "nostalgia",
        "after school",
        "retro tv"
    ],
    "i love lucy": [
        "lucille ball",
        "classic sitcom",
        "1950s",
        "vintage comedy",
        "black and white",
        "retro tv",
        "family comedy"
    ],
    "breaking bad": [
        "crime drama",
        "walter white",
        "meth",
        "amc",
        "thriller",
        "antihero",
        "new mexico",
        "heisenberg"
    ],
    "better call saul": [
        "crime drama",
        "legal drama",
        "jimmy mcgill",
        "saul goodman",
        "lawyers",
        "breaking bad",
        "amc"
    ],
    "gilligans island": [
        "classic sitcom",
        "castaways",
        "desert island",
        "retro tv",
        "comedy",
        "vintage television",
        "1960s"
    ],
    "whose line is it anyway": [
        "improv comedy",
        "improvisation",
        "comedy games",
        "funny",
        "unscripted",
        "sketch humor",
        "drew carey"
    ],
    "kids in the hall": [
        "sketch comedy",
        "canadian comedy",
        "parody",
        "satire",
        "alternative comedy",
        "comedy troupe",
        "cult tv"
    ],
    "sliders": [
        "sci fi",
        "parallel universes",
        "alternate reality",
        "science fiction",
        "dimensional travel",
        "adventure",
        "1990s tv"
    ],
    "disney channel classic": [
        "disney channel",
        "classic disney",
        "kids shows",
        "family television",
        "nostalgia",
        "retro shows",
        "2000s"
    ],
    "thex files": [
        "sci fi",
        "aliens",
        "paranormal",
        "fbi",
        "conspiracies",
        "mystery",
        "supernatural",
        "mulder and scully"
    ],
    "twin peaks show": [
        "mystery",
        "david lynch",
        "surreal",
        "crime drama",
        "supernatural",
        "cult tv",
        "small town",
        "thriller"
    ],
    "eastbound and down": [
        "comedy",
        "baseball",
        "kenny powers",
        "sports comedy",
        "hbo",
        "dark humor",
        "sitcom"
    ],
    "star trek tng": [
        "science fiction",
        "sci fi",
        "star trek",
        "space exploration",
        "starship enterprise",
        "captain picard",
        "aliens",
        "federation"
    ],
    "doctor who classic": [
        "doctor who",
        "science fiction",
        "sci fi",
        "time travel",
        "tardis",
        "british television",
        "bbc",
        "adventure"
    ],
    "spike tv man cave": [
        "spike tv",
        "mens entertainment",
        "action",
        "reality television",
        "sports",
        "extreme entertainment",
        "retro cable"
    ],
    "madtv": [
        "sketch comedy",
        "parody",
        "satire",
        "impressions",
        "late night",
        "funny",
        "fox comedy"
    ],
    "true detective": [
        "crime drama",
        "detectives",
        "mystery",
        "noir",
        "investigation",
        "hbo",
        "thriller",
        "police"
    ],
    "joe pera talks with you": [
        "gentle comedy",
        "joe pera",
        "adult swim",
        "dry humor",
        "wholesome",
        "slice of life",
        "offbeat comedy"
    ],
    "family guy show": [
        "family guy",
        "adult animation",
        "sitcom",
        "satire",
        "griffin family",
        "comedy",
        "fox cartoons"
    ],
    "animeforadults": [
        "anime",
        "japanese animation",
        "mature anime",
        "seinen",
        "action anime",
        "fantasy",
        "adult animation"
    ],
    "south park show": [
        "south park",
        "adult cartoon",
        "satire",
        "comedy central",
        "dark humor",
        "animation",
        "raunchy comedy"
    ],
    "crayon shin chan": [
        "anime",
        "japanese cartoons",
        "family comedy",
        "shin chan",
        "animation",
        "slice of life",
        "kids comedy",
        "crayon shin chan"
    ],
    "best of nick toons": [
        "nicktoons",
        "nickelodeon",
        "cartoons",
        "1990s nostalgia",
        "kids animation",
        "retro cartoons",
        "classic nick"
    ],
    "looneytuneschannel": [
        "looney tunes",
        "classic cartoons",
        "bugs bunny",
        "daffy duck",
        "slapstick",
        "warner bros",
        "animation"
    ],
    "spongebob squarepants": [
        "spongebob",
        "nickelodeon",
        "underwater comedy",
        "bikini bottom",
        "patrick star",
        "kids cartoon",
        "animation"
    ],
    "beavisandbutt head": [
        "beavis and butt head",
        "mtv",
        "1990s comedy",
        "adult animation",
        "satire",
        "music television",
        "cartoon"
    ],
    "ren and stimpy": [
        "ren and stimpy",
        "nickelodeon",
        "gross out humor",
        "1990s cartoons",
        "slapstick",
        "retro animation",
        "comedy"
    ],
    "futurama show": [
        "futurama",
        "sci fi",
        "science fiction",
        "space comedy",
        "bender",
        "robots",
        "adult animation",
        "sitcom"
    ],
    "king of the hill": [
        "king of the hill",
        "hank hill",
        "texas",
        "sitcom",
        "adult cartoon",
        "propane",
        "comedy"
    ],
    "bobs burgers": [
        "bobs burgers",
        "animated sitcom",
        "belcher family",
        "restaurant",
        "comedy",
        "adult animation",
        "fox"
    ],
    "treehouse of horror": [
        "simpsons",
        "halloween",
        "horror parody",
        "scary cartoons",
        "anthology",
        "spooky",
        "animated comedy"
    ],
    "classic simpsons": [
        "the simpsons",
        "classic seasons",
        "1990s",
        "retro cartoons",
        "springfield",
        "satire",
        "animated sitcom"
    ],
    "the simpsons": [
        "simpsons",
        "animated sitcom",
        "homer simpson",        "springfield",
        "family comedy",
        "satire",
        "fox"
    ],
    "animation for adults": [
        "adult animation",
        "mature cartoons",
        "adult comedy",
        "animated series",
        "satire",
        "cartoons",
        "comedy"
    ],
    "classic spongebob": [
        "spongebob",
        "retro nickelodeon",
        "classic cartoons",
        "underwater",
        "patrick star",
        "kids animation",
        "nostalgia"
    ],
    "cartoonnetworkchannel": [
        "cartoon network",
        "cartoons",
        "kids animation",
        "2000s nostalgia",
        "retro cartoons",
        "animated shows",
        "90s tv"
    ],
    "hanna barbera": [
        "hanna barbera",
        "classic cartoons",
        "scooby doo",
        "the flintstones",
        "the jetsons",
        "retro animation",
        "kids tv"
    ],
    "regular show": [
        "regular show",
        "cartoon network",
        "mordecai",
        "rigby",
        "surreal comedy",
        "animated sitcom",
        "cartoons"
    ],
    "the cleveland show": [
        "cleveland show",
        "animated sitcom",
        "family comedy",
        "adult cartoon",
        "fox",
        "satire",
        "spin off"
    ],
    "hey arnold": [
        "hey arnold",
        "nickelodeon",
        "1990s cartoons",
        "school kids",
        "city adventures",
        "animation",
        "nostalgia"
    ],
    "home movies": [
        "home movies cartoon",
        "adult swim",
        "brendon small",
        "animated comedy",
        "filmmaking",
        "improv comedy",
        "cult cartoon"
    ],
    "ed edd n eddy": [
        "ed edd n eddy",
        "cartoon network",
        "1990s cartoons",
        "comedy",
        "jawbreakers",
        "kids animation",
        "nostalgia"
    ],
    "rickandmortytv": [
        "rick and morty",
        "adult swim",
        "science fiction",
        "sci fi",
        "multiverse",
        "portal adventures",
        "dark comedy"
    ],
    "best of adult swim": [
        "adult swim",
        "late night animation",
        "adult cartoons",
        "surreal comedy",
        "anime",
        "comedy",
        "cartoon network"
    ],
    "attack on titan channel": [
        "attack on titan",
        "anime",
        "dark fantasy",
        "titans",
        "action",
        "japanese animation",
        "shonen",
        "giants"
    ],
    "phineas and ferb": [
        "phineas and ferb",
        "disney",
        "cartoons",
        "inventions",
        "summer adventures",
        "family comedy",
        "animation"
    ],
    "dragon ball z": [
        "dragon ball z",
        "anime",
        "martial arts",
        "goku",
        "saiyans",
        "action",
        "fighting",
        "shonen"
    ],
    "american dad": [
        "american dad",
        "animated sitcom",
        "stan smith",
        "cia",
        "satire",
        "adult comedy",
        "fox",
        "adult cartoons"
    ],
    "uncensored family guy": [
        "family guy",
        "uncensored comedy",
        "adult humor",
        "griffin family",
        "raunchy",
        "satire",
        "adult cartoons"
    ],
    "tom and jerry": [
        "tom and jerry",
        "classic cartoons",
        "cat and mouse",
        "slapstick",
        "hanna barbera",
        "kids animation",
        "retro"
    ],
    "archer show": [
        "archer",
        "spy comedy",
        "espionage",
        "adult animation",
        "satire",
        "sterling archer",
        "fx",
        "sitcom"
    ],
    "aqua teen hunger force show": [
        "aqua teen hunger force",
        "adult swim",
        "surreal comedy",
        "absurd humor",
        "adult animation",
        "cult cartoons",
        "comedy"
    ],
    "dr katz professional therapist": [
        "dr katz",
        "animated sitcom",
        "therapy",
        "standup comedy",
        "comedy central",
        "1990s",
        "squigglevision"
    ],
    "metal maniacs": [
        "heavy metal",
        "rock music",
        "metal bands",
        "hard rock",
        "concerts",
        "headbanging",
        "music videos",
        "metalheads"
    ],
    "jackass tv": [
        "jackass",
        "stunts",
        "pranks",
        "reality television",
        "extreme comedy",
        "mtv",
        "slapstick",
        "dangerous stunts"
    ],
    "the 3 stooges": [
        "three stooges",
        "slapstick",
        "classic comedy",
        "moe larry curly",
        "physical comedy",
        "vintage shorts",
        "old movies"
    ],
    "spider man channel": [
        "spider man",
        "marvel",
        "superhero",
        "comic books",
        "peter parker",
        "action",
        "animated heroes",
        "adventure"
    ],
    "cinco cinema experience": [
        "cinema",
        "cult movies",
        "film",
        "oddity",
        "unusual films",
        "movie experience",
        "alternative entertainment",
        "tim and eric",
        "cinco",
        "adult swim"
    ],
    "anthology horror": [
        "horror",
        "anthology",
        "scary stories",
        "supernatural",
        "suspense",
        "creepy",
        "terror",
        "horror episodes"
    ]
};

    // Supplement curated tags; also infer relevant tags for new channels.
    var GENRE_RULES = [
        { test: /slasher|horror|haunt|ghost|scary|fright|creep|zombie|vampire|monster|terror|scream|nightmare|spooky/i,
          tags: ['horror', 'scary', 'slasher', 'thriller', 'suspense'] },
        { test: /comedy|comedies|sitcom|funny|humor|laugh|standup/i,
          tags: ['comedy', 'funny', 'humor', 'sitcom'] },
        { test: /action|adventure|martial|kungfu|superhero/i,
          tags: ['action', 'adventure', 'thriller'] },
        { test: /sci.?fi|science.?fiction|space|alien|futuristic|cyberpunk/i,
          tags: ['sci-fi', 'scifi', 'science fiction', 'space', 'fantasy'] },
        { test: /sports?|football|baseball|basketball|soccer|hockey|tennis|wrestling|boxing|racing/i,
          tags: ['sports', 'athletics', 'games'] },
        { test: /cartoon|animation|animated|anime|toons/i,
          tags: ['cartoons', 'animation', 'animated', 'anime'] },
        { test: /documentary|documentaries|history|nature|wildlife|educational/i,
          tags: ['documentary', 'educational', 'nonfiction'] },
        { test: /music|concert|rock|hip.?hop|jazz|metal|pop.?hits/i,
          tags: ['music', 'concerts', 'songs'] },
        { test: /drama|romance|romantic|soap.?opera/i,
          tags: ['drama', 'romance', 'relationships'] },
        { test: /classic|retro|vintage|oldies|nostalgia/i,
          tags: ['classic', 'retro', 'vintage', 'nostalgia'] },
        { test: /mystery|detective|crime|whodunit/i,
          tags: ['mystery', 'crime', 'detective', 'suspense'] },
        { test: /video.?game|gaming|gameplay|esports/i,
          tags: ['gaming', 'video games', 'esports'] },
        { test: /kids|children|family/i,
          tags: ['kids', 'family', 'children'] }
    ];

    function normalize(text) {
        return String(text || '').toLowerCase()
            .replace(/&/g, ' and ')
            .replace(/[^a-z0-9]+/g, ' ')
            .replace(/\s+/g, ' ').trim();
    }

    function channelTags(name, room, link, image) {
        var normalizedName = normalize(name);
        var normalizedRoom = normalize(room);
        var combined = normalizedName + ' ' + normalizedRoom;
        var compact = combined.replace(/\s/g, '');
        var found = [];

        function add(tags) {
            (Array.isArray(tags) ? tags : String(tags || '').split(',')).forEach(function (tag) {
                var clean = normalize(tag);
                if (clean && found.indexOf(clean) < 0) found.push(clean);
            });
        }

        var isCurated = false;
        [normalizedRoom, normalizedName, compact].forEach(function (key) {
            if (Object.prototype.hasOwnProperty.call(CHANNEL_TAGS, key)) {
                add(CHANNEL_TAGS[key]);
                isCurated = true;
            }
        });
        GENRE_RULES.forEach(function (rule) {
            if (rule.test.test(combined) || rule.test.test(compact)) add(rule.tags);
        });
        [link, image].forEach(function (node) {
            if (!node) return;
            add(node.getAttribute('data-tags'));
            add(node.getAttribute('data-genres'));
            add(node.getAttribute('data-keywords'));
        });

        // New MOTD channels (not in the current 97) get useful tags based
        // on the section in which their banner appears. Curated entries
        // above are always used first and never overwritten by inference.
        if (!isCurated) {
            var section = getBannerSection(link);
            var sectionTags = {
                'movies': ['movies', 'cinema', 'film', 'movie night', 'feature films', 'entertainment'],
                't v': ['television', 'tv shows', 'series', 'episodes', 'broadcast', 'entertainment'],
                'tv': ['television', 'tv shows', 'series', 'episodes', 'broadcast', 'entertainment'],
                'animation': ['animation', 'cartoons', 'animated series', 'cartoon shows', 'illustrated stories', 'entertainment'],
                'other': ['variety', 'entertainment', 'specialty channels', 'shows', 'programming', 'television']
            };
            if (sectionTags[section]) add(sectionTags[section]);
            if (found.length < 5) add(['entertainment', 'tv', 'shows', 'channels', 'streaming', 'videos']);
        }
        return found;
    }

    function getBannerSection(link) {
        var banners = link && link.closest && link.closest('.motd-banners');
        if (!banners) return '';
        var node = banners.closest('.dbn-carousel-shell') || banners;
        // Heading and banner container are sibling sections in DBN MOTD.
        for (var i = 0; node && i < 20; i++, node = node.previousElementSibling) {
            if (node.matches && node.matches('.movies-heading')) return normalize(node.textContent);
        }
        return '';
    }


    function findMOTD() {
        return document.getElementById('motd') ||
            document.querySelector('#motdwrap, .motd-container, .motd');
    }

    function channelRoom(raw) {
        if(typeof raw!=='string'||!raw.trim())return null;
        raw=raw.trim();
        try{
            var bare=/^([a-zA-Z0-9_-]+)\/?(?:[?#].*)?$/.exec(raw);
            if(bare)return bare[1];
            if(!/^(?:https?:\/\/|\/\/|\/?r\/)/i.test(raw))return null;
            var u=new URL(raw,location.origin+'/');
            if(!/^https?:$/.test(u.protocol)||!['cytu.be','www.cytu.be'].includes(u.hostname.toLowerCase()))return null;
            var m=/^\/r\/([^/?#]+)\/?$/i.exec(u.pathname);
            var room=m?decodeURIComponent(m[1]):null;
            return room&&/^[a-zA-Z0-9_-]+$/.test(room)?room:null;
        }catch(_){return null;}
    }

    function collectChannels() {
        var unique = new Map();
        // Original banner links remain in the DOM when carousels are running.
        document.querySelectorAll('.motd-banners .column a[href]').forEach(function (link) {
            var room = channelRoom(link.getAttribute('href'));
            if (!room) return;
            var key = room.toLowerCase();

            var image = link.querySelector('img');
            var overlayName = link.querySelector('.dbn-viewer-name-v6');
            var name = (
                (image && image.getAttribute('alt')) ||
                link.getAttribute('aria-label') ||
                (overlayName && overlayName.textContent) ||
                link.getAttribute('title') ||
                room.replace(/[-_]/g, ' ')
            ).trim();
            if (!name) name = room;

            var tags = channelTags(name, room, link, image);
            var next = {
                room: room,
                name: name,
                tags: tags,
                url: '/r/' + encodeURIComponent(room),
                search: normalize(name + ' ' + room + ' ' + tags.join(' '))
            };

            // Prefer a fuller channel name, e.g., image alt instead of room slug.
            if (!unique.has(key) || next.name.length > unique.get(key).name.length) {
                unique.set(key, next);
            }
        });
        return Array.from(unique.values()).sort(function (a, b) {
            return a.name.localeCompare(b.name);
        });
    }

    function addStyles() {
        if (document.getElementById(STYLE_ID)) return;
        var css = document.createElement('style');
        css.id = STYLE_ID;
        css.textContent = `
#${ROOT_ID}, #${ROOT_ID} * { box-sizing:border-box; }
#${ROOT_ID} {
    width:min(100%,1050px); margin:18px auto 26px; padding:18px 18px 16px;
    color:#fff; text-align:center; font-family:Arial,Helvetica,sans-serif;
    background:linear-gradient(130deg,rgba(40,0,0,.97),rgba(4,4,10,.98) 55%,rgba(57,0,0,.95));
    border:2px solid #e52828; border-radius:13px;
    box-shadow:inset 0 0 22px rgba(229,20,20,.15),0 0 10px rgba(255,0,0,.65),0 0 28px rgba(255,0,0,.22);
    position:relative; z-index:2;
}
#${ROOT_ID} .dbn-search-title { margin:0 0 5px; font-size:clamp(19px,3vw,29px); font-weight:900; letter-spacing:1.3px; text-transform:uppercase; text-shadow:0 0 8px #f00,0 0 15px rgba(255,0,0,.6); }
#${ROOT_ID} .dbn-search-caption { margin:0 0 13px; color:#ddd; font-size:13px; }
#${ROOT_ID} .dbn-search-field { display:flex; align-items:center; gap:10px; padding:5px 13px; border:1px solid #ec4949; border-radius:9px; background:rgba(0,0,0,.92); box-shadow:inset 0 0 10px rgba(180,0,0,.2); }
#${ROOT_ID} .dbn-search-symbol { font-size:22px; flex:none; }
#${ROOT_ID} .dbn-search-input { display:block; flex:1; min-width:0; width:100%; height:43px; margin:0; padding:6px 0; border:0!important; outline:0!important; background:transparent!important; color:#fff!important; box-shadow:none!important; font-size:clamp(14px,2vw,18px); }
#${ROOT_ID} .dbn-search-input::placeholder { color:#aaa!important; opacity:1; }
#${ROOT_ID} .dbn-search-input:focus { box-shadow:none!important; }
#${ROOT_ID} .dbn-search-field:focus-within { border-color:#fff; box-shadow:0 0 12px rgba(255,0,0,.65); }
#${ROOT_ID} .dbn-search-clear { display:none; flex:none; cursor:pointer; color:#fff; font-size:13px; background:#701111; border:1px solid #b22; border-radius:6px; padding:5px 9px; }
#${ROOT_ID} .dbn-search-clear:hover { background:#aa1414; }
#${ROOT_ID} .dbn-search-status { margin:8px 0 0; color:#ffb5b5; font-size:12px; min-height:15px; }
#${ROOT_ID} .dbn-search-results { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr)); gap:7px; margin-top:10px; text-align:left; }
#${ROOT_ID} .dbn-search-result { display:flex; flex-direction:column; gap:3px; min-width:0; padding:11px 12px; color:#fff!important; text-decoration:none!important; background:rgba(30,0,0,.92); border:1px solid rgba(255,80,80,.55); border-radius:7px; transition:background .15s,border-color .15s,transform .15s; }
#${ROOT_ID} .dbn-search-result:hover, #${ROOT_ID} .dbn-search-result:focus-visible { background:rgba(96,0,0,.95); border-color:#fff; transform:translateY(-1px); outline:0; }
#${ROOT_ID} .dbn-search-result-name { font-size:14px; font-weight:800; line-height:1.3; overflow-wrap:anywhere; }
#${ROOT_ID} .dbn-search-result-room { color:#ffaaaa; font-size:11px; overflow-wrap:anywhere; }
#${ROOT_ID} .dbn-search-result-tags { color:#f3baba; font-size:11px; overflow-wrap:anywhere; }
#${ROOT_ID} .dbn-search-genres { display:flex; flex-wrap:wrap; justify-content:center; align-items:center; gap:6px; margin-top:10px; }
#${ROOT_ID} .dbn-search-genres-label { color:#dfc0c0; font-size:11px; margin-right:3px; }
#${ROOT_ID} .dbn-search-genre { cursor:pointer; background:rgba(76,11,18,.85); color:#ffdede; font-size:11px; border:1px solid #9d454c; border-radius:15px; padding:5px 10px; }
#${ROOT_ID} .dbn-search-genre:hover, #${ROOT_ID} .dbn-search-genre[aria-pressed="true"] { background:#bc1a26; border-color:#fff; color:#fff; }
#${ROOT_ID} .dbn-search-empty { grid-column:1/-1; text-align:center; padding:12px; color:#ffb9b9; font-size:13px; }
#${ROOT_ID} .dbn233-filter-bar{display:flex;flex-wrap:wrap;justify-content:center;align-items:end;gap:6px 10px;margin-top:10px;}
#${ROOT_ID} .dbn233-filter{display:flex;align-items:center;gap:5px;min-width:0;margin:0;color:#efc9c9;font-size:11px;font-weight:700;}
#${ROOT_ID} .dbn233-filter-label{white-space:nowrap;}
#${ROOT_ID} .dbn233-filter select{box-sizing:border-box!important;min-width:0;max-width:100%;width:auto;height:29px!important;margin:0!important;padding:3px 6px!important;font:700 11px Arial,sans-serif!important;color:#f8e5e5!important;background:#210d10!important;border:1px solid #805056!important;border-radius:5px!important;box-shadow:none!important;cursor:pointer;}
#${ROOT_ID} .dbn233-filter select option{color:#fff;background:#210d10;}
#${ROOT_ID} .dbn233-filter select:focus-visible,#${ROOT_ID} .dbn233-browse:focus-visible,#${ROOT_ID} .dbn233-more:focus-visible{outline:2px solid #ffb3b6;outline-offset:2px;}
#${ROOT_ID} .dbn233-browse,#${ROOT_ID} .dbn233-more{color:#fff!important;background:#61161b!important;border:1px solid #a34c52!important;border-radius:5px!important;font:700 11px Arial,sans-serif!important;line-height:15px!important;padding:6px 9px!important;cursor:pointer;white-space:nowrap;}
#${ROOT_ID} .dbn233-browse:hover,#${ROOT_ID} .dbn233-more:hover{background:#92222a!important;}
#${ROOT_ID} .dbn233-more{display:block;margin:8px auto 0;}
#${ROOT_ID} .dbn233-more[hidden],#${ROOT_ID} .dbn-search-results[hidden],#${ROOT_ID} .dbn-search-result-tags[hidden]{display:none!important;}
#${ROOT_ID} .dbn233-status-row{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:2px 10px;margin-top:8px;min-height:15px;text-align:left;}
#${ROOT_ID} .dbn233-status-row .dbn-search-status{margin:0;flex:1;min-width:0;}
#${ROOT_ID} .dbn233-live-status{font:11px Arial,sans-serif;color:#c7b6b7;white-space:nowrap;}
#${ROOT_ID} .dbn233-live-status[data-state="fresh"]{color:#a2dfb9;}
#${ROOT_ID} .dbn233-result-head{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:4px 7px;min-width:0;}
#${ROOT_ID} .dbn-search-result-name{flex:1 1 100px;min-width:0;}
#${ROOT_ID} .dbn233-search-count{flex:0 0 auto;display:inline-flex;align-items:center;gap:4px;max-width:100%;border:1px solid #655356;border-radius:4px;padding:2px 5px;color:#cfc4c5;background:#211b1c;font:800 10px/12px Arial,sans-serif;white-space:nowrap;}
#${ROOT_ID} .dbn233-search-count:before{content:'';width:5px;height:5px;flex:0 0 5px;background:#b4a7a8;border-radius:50%;}
#${ROOT_ID} .dbn233-search-count[data-state="active"]{color:#d1f7dd;border-color:#4d805d;background:#172c20;}
#${ROOT_ID} .dbn233-search-count[data-state="active"]:before{background:#82e6a3;}
#${ROOT_ID} .dbn233-search-count[data-state="inactive"]{color:#d3d5d5;background:#242728;border-color:#61696b;}
#${ROOT_ID} .dbn233-search-count[data-state="inactive"]:before{background:#a4a9a9;}
@media(max-width:600px){#${ROOT_ID} .dbn233-filter-bar{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;align-items:stretch;}#${ROOT_ID} .dbn233-filter{display:flex;flex-direction:column;align-items:stretch;text-align:left;gap:3px;}#${ROOT_ID} .dbn233-filter select{width:100%;}#${ROOT_ID} .dbn233-browse{align-self:end;min-height:29px;}}
@media(max-width:600px) { #${ROOT_ID} { padding:12px 10px; margin:11px auto 16px; } #${ROOT_ID} .dbn-search-input { height:36px; } #${ROOT_ID} .dbn-search-results { grid-template-columns:1fr; } }
@media(prefers-reduced-motion:reduce) { #${ROOT_ID} .dbn-search-result { transition:none; } }
#${ROOT_ID} .dbn235-view-controls{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:6px;min-width:0;}
#${ROOT_ID} .dbn235-favorites{box-sizing:border-box!important;display:inline-flex!important;align-items:center;justify-content:center;gap:7px;min-height:35px!important;padding:5px 11px!important;margin:0!important;font:900 12px/16px Arial,sans-serif!important;letter-spacing:.15px;color:#2d1c0b!important;background:linear-gradient(180deg,#ffe1a0 0%,#f5c66f 52%,#d99c44 100%)!important;border:1px solid #ffe5a6!important;border-radius:6px!important;box-shadow:0 0 0 1px rgba(238,176,76,.25),0 0 10px rgba(247,184,70,.34),inset 0 1px 0 rgba(255,255,255,.62)!important;cursor:pointer;white-space:nowrap;text-shadow:none!important;transition:none!important;animation:none!important;transform:none!important;}
#${ROOT_ID} .dbn236-favorites-icon{display:inline-flex;align-items:center;justify-content:center;flex:0 0 19px;width:19px;font:700 20px/1 Arial,sans-serif;color:#583514;text-shadow:0 1px 0 rgba(255,255,255,.55)!important;}
#${ROOT_ID} .dbn236-favorites-label{font:inherit;color:inherit;white-space:nowrap;}
#${ROOT_ID} .dbn236-favorites-count{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;flex:0 0 28px;width:28px;height:20px;padding:0 3px;border:1px solid #694016;border-radius:10px;background:#4a2d14;color:#fff1c7;font:800 11px/14px Arial,sans-serif;font-variant-numeric:tabular-nums;text-shadow:none;}
#${ROOT_ID} .dbn235-favorites:hover{background:linear-gradient(180deg,#fff0c2,#ffdb8b 52%,#eeb65c)!important;border-color:#fff4d5!important;color:#2d1c0b!important;}
#${ROOT_ID} .dbn235-favorites[aria-pressed="true"]{background:linear-gradient(180deg,#fff1c9,#ffdc89 52%,#f1b555)!important;border-color:#fff9e6!important;box-shadow:inset 0 0 0 2px #916023,0 0 0 1px #e0aa5b,0 0 12px rgba(255,194,86,.46)!important;}
#${ROOT_ID} .dbn235-favorites[aria-pressed="true"] .dbn236-favorites-count{background:#2d1b0d;border-color:#412711;}
#${ROOT_ID} .dbn235-favorites:focus-visible,#${ROOT_ID} .dbn235-favorite-star:focus-visible{outline:2px solid #fff1cb!important;outline-offset:2px!important;}
#${ROOT_ID} .dbn235-result-card{position:relative;display:flex;align-items:stretch;min-width:0;}
#${ROOT_ID} .dbn235-result-card .dbn-search-result{width:100%;flex:1;min-width:0;padding-left:44px;transform:none!important;}
#${ROOT_ID} .dbn235-favorite-star{position:absolute!important;left:5px;top:6px;box-sizing:border-box!important;display:flex!important;align-items:center;justify-content:center;width:34px!important;height:34px!important;padding:0!important;margin:0!important;min-width:0!important;min-height:0!important;z-index:2;font:400 23px/1 Arial,sans-serif!important;letter-spacing:0!important;color:#cbb7b8!important;background:rgba(25,15,17,.9)!important;border:1px solid #603c42!important;border-radius:6px!important;box-shadow:none!important;text-shadow:none!important;cursor:pointer;touch-action:manipulation;}
#${ROOT_ID} .dbn235-favorite-star:hover{color:#ffdf9a!important;background:#47311c!important;border-color:#d7a362!important;}
#${ROOT_ID} .dbn235-favorite-star[data-saved="true"]{color:#ffd279!important;background:#35271a!important;border-color:#ad824d!important;}
#${ROOT_ID} .dbn235-favorite-note{margin-top:6px;color:#ffda9c;text-align:left;font:11px/15px Arial,sans-serif;}
#${ROOT_ID} .dbn235-favorite-note[hidden]{display:none!important;}
@media(max-width:600px){
    #${ROOT_ID} .dbn235-view-controls{justify-content:stretch;align-self:end;gap:4px;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,142px),1fr));}
    #${ROOT_ID} .dbn235-view-controls .dbn233-browse{min-width:0;width:100%;padding:5px 6px!important;}
    #${ROOT_ID} .dbn235-favorites{min-width:0;width:100%;padding:5px 6px!important;gap:5px;font-size:11px!important;}
    #${ROOT_ID} .dbn236-favorites-icon{font-size:18px;flex-basis:18px;width:18px;}
    #${ROOT_ID} .dbn235-favorite-star{width:38px!important;height:38px!important;top:6px;left:5px;}
    #${ROOT_ID} .dbn235-result-card .dbn-search-result{padding-left:48px;}
}
#${ROOT_ID} .dbn237-recent{box-sizing:border-box!important;display:inline-flex!important;align-items:center;justify-content:center;gap:6px;min-height:35px!important;padding:5px 10px!important;margin:0!important;font:800 12px/16px Arial,sans-serif!important;letter-spacing:.1px;color:#d8f3f9!important;background:linear-gradient(180deg,#2f4853,#1d303a)!important;border:1px solid #699aa7!important;border-radius:6px!important;box-shadow:inset 0 1px 0 rgba(211,238,247,.13)!important;cursor:pointer;white-space:nowrap;text-shadow:none!important;transition:none!important;animation:none!important;transform:none!important;}
#${ROOT_ID} .dbn237-recent:hover,#${ROOT_ID} .dbn237-recent[aria-pressed="true"]{background:linear-gradient(180deg,#426677,#2d4652)!important;border-color:#b6e5f0!important;color:#f1fbff!important;}
#${ROOT_ID} .dbn237-recent[aria-pressed="true"]{box-shadow:inset 0 0 0 1px #99c9d8,0 0 8px rgba(117,194,215,.26)!important;}
#${ROOT_ID} .dbn237-recent-icon{display:inline-flex;flex:0 0 18px;width:18px;justify-content:center;font:700 19px/1 Arial,sans-serif;color:#a6dcf0;}
#${ROOT_ID} .dbn237-recent-label{font:inherit;color:inherit;white-space:nowrap;}
#${ROOT_ID} .dbn237-recent-count{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;flex:0 0 22px;width:22px;height:20px;border:1px solid #597c89;border-radius:10px;background:#15252c;color:#d8f3f9;font:800 11px/14px Arial,sans-serif;font-variant-numeric:tabular-nums;}
#${ROOT_ID} .dbn237-recent:focus-visible,#${ROOT_ID} .dbn237-clear-recent:focus-visible{outline:2px solid #c7edfa!important;outline-offset:2px!important;}
#${ROOT_ID} .dbn237-clear-recent{display:inline-flex;align-items:center;justify-content:center;background:#25353d!important;border:1px solid #607985!important;border-radius:4px!important;color:#d1e8ed!important;font:700 11px/15px Arial,sans-serif!important;padding:3px 7px!important;margin:0!important;cursor:pointer;white-space:nowrap;}
#${ROOT_ID} .dbn237-clear-recent:hover{background:#395460!important;color:#fff!important;}
#${ROOT_ID} .dbn237-recent-note{margin-top:6px;color:#b8dbe4;text-align:left;font:11px/15px Arial,sans-serif;}
#${ROOT_ID} .dbn237-recent-note[hidden],#${ROOT_ID} .dbn237-clear-recent[hidden]{display:none!important;}
@media(max-width:600px){
    #${ROOT_ID} .dbn235-view-controls{display:contents;}
    #${ROOT_ID} .dbn235-view-controls .dbn233-browse{align-self:end;min-height:35px!important;}
    #${ROOT_ID} .dbn237-recent{min-width:0;width:100%;padding:5px 5px!important;gap:4px;font-size:11px!important;}
    #${ROOT_ID} .dbn237-recent-icon{font-size:17px;flex-basis:15px;width:15px;}
    #${ROOT_ID} .dbn237-recent-count{flex-basis:20px;width:20px;}
}
#${ROOT_ID} .dbn238-surprise{box-sizing:border-box!important;display:inline-flex!important;align-items:center;justify-content:center;gap:6px;min-height:35px!important;padding:5px 10px!important;margin:0!important;font:800 12px/16px Arial,sans-serif!important;letter-spacing:.1px;color:#f1dcff!important;background:linear-gradient(180deg,#573579,#37224d)!important;border:1px solid #a17bc8!important;border-radius:6px!important;box-shadow:inset 0 1px 0 rgba(231,200,255,.18)!important;cursor:pointer;white-space:nowrap;text-shadow:none!important;transition:none!important;animation:none!important;transform:none!important;}
#${ROOT_ID} .dbn238-surprise:hover,#${ROOT_ID} .dbn238-surprise[aria-pressed="true"]{background:linear-gradient(180deg,#77509a,#53366f)!important;border-color:#dfb8fa!important;color:#fff5ff!important;}
#${ROOT_ID} .dbn238-surprise[aria-pressed="true"]{box-shadow:inset 0 0 0 1px #c69be9,0 0 9px rgba(169,112,221,.3)!important;}
#${ROOT_ID} .dbn238-surprise-icon{display:inline-flex;flex:0 0 18px;width:18px;justify-content:center;font:700 19px/1 Arial,sans-serif;color:#e0b6ff;}
#${ROOT_ID} .dbn238-surprise-label{font:inherit;color:inherit;white-space:nowrap;}
#${ROOT_ID} .dbn238-surprise:focus-visible,#${ROOT_ID} .dbn238-surprise-visit:focus-visible,#${ROOT_ID} .dbn238-surprise-again:focus-visible{outline:2px solid #ead0ff!important;outline-offset:2px!important;}
#${ROOT_ID} .dbn238-surprise-panel{box-sizing:border-box;grid-column:1/-1;display:flex;flex-direction:column;gap:7px;min-width:0;padding:12px 14px;background:linear-gradient(120deg,#271b35,#1b131e 58%,#21151e);border:1px solid #775596;border-left:3px solid #c091ef;border-radius:7px;text-align:left;}
#${ROOT_ID} .dbn238-surprise-top{display:flex;align-items:center;justify-content:space-between;gap:6px;}
#${ROOT_ID} .dbn238-surprise-heading{font:800 11px/15px Arial,sans-serif;letter-spacing:.7px;color:#d6b5ef;}
#${ROOT_ID} .dbn238-surprise-choice{display:flex;min-width:0;align-items:center;}
#${ROOT_ID} .dbn238-surprise-info{flex:1;min-width:0;}
#${ROOT_ID} .dbn238-surprise-headline{display:flex;align-items:baseline;flex-wrap:wrap;gap:5px 12px;}
#${ROOT_ID} .dbn238-surprise-name{font:900 clamp(17px,2.5vw,23px)/1.24 Arial,sans-serif;color:#fff4ff;overflow-wrap:anywhere;}
#${ROOT_ID} .dbn238-surprise-viewers{font-size:11px;line-height:15px;}
#${ROOT_ID} .dbn238-surprise-tags{margin-top:3px;color:#d7c5e4;font:11px/15px Arial,sans-serif;overflow-wrap:anywhere;}
#${ROOT_ID} .dbn238-surprise-actions{display:flex;flex-wrap:wrap;align-items:center;gap:7px;}
#${ROOT_ID} .dbn238-surprise-visit,#${ROOT_ID} .dbn238-surprise-again{box-sizing:border-box!important;display:inline-flex!important;align-items:center;justify-content:center;min-height:32px!important;padding:6px 12px!important;margin:0!important;font:800 12px/16px Arial,sans-serif!important;border-radius:5px!important;text-decoration:none!important;cursor:pointer;white-space:nowrap;box-shadow:none!important;}
#${ROOT_ID} .dbn238-surprise-visit{color:#23122f!important;background:linear-gradient(180deg,#e6c8ff,#b28bd6)!important;border:1px solid #e7caff!important;}
#${ROOT_ID} .dbn238-surprise-visit:hover{background:#f2e1ff!important;}
#${ROOT_ID} .dbn238-surprise-again{color:#ecd8fc!important;background:#49305e!important;border:1px solid #8e6aaf!important;}
#${ROOT_ID} .dbn238-surprise-again:hover:not(:disabled){background:#694787!important;}
#${ROOT_ID} .dbn238-surprise-again:disabled{opacity:.48;cursor:default;}
#${ROOT_ID} .dbn238-surprise-note{color:#cdbed9;font:11px/15px Arial,sans-serif;overflow-wrap:anywhere;}
#${ROOT_ID} .dbn238-surprise-choice[hidden],#${ROOT_ID} .dbn238-surprise-visit[hidden],#${ROOT_ID} .dbn238-surprise-tags[hidden]{display:none!important;}
@media(max-width:600px){
    #${ROOT_ID} .dbn238-surprise{grid-column:1/-1;min-width:0;width:100%;padding:5px 8px!important;font-size:11px!important;}
    #${ROOT_ID} .dbn238-surprise-panel{padding:10px;}
    #${ROOT_ID} .dbn238-surprise-actions>*{flex:1;min-width:100px;}
}
/* V240: full title wrapping, with space reserved for common two-line titles. */
#${ROOT_ID} .dbn239-now-playing{display:grid;grid-template-columns:minmax(0,1fr);align-content:start;gap:1px;min-width:0;min-height:39px;margin:2px 0;line-height:14px}
#${ROOT_ID} .dbn239-playing-label{font:800 9px/10px Arial,sans-serif;letter-spacing:.6px;text-transform:uppercase;color:#e5a7a7}
#${ROOT_ID} .dbn239-playing-text{display:block;min-width:0;max-width:100%;white-space:normal;overflow-wrap:anywhere;word-break:normal;line-height:14px;font:600 12px/14px Arial,sans-serif;color:#fff1ef}
#${ROOT_ID} .dbn239-now-playing[data-state="unknown"] .dbn239-playing-text{color:#c2adad;font-weight:400}
#${ROOT_ID} .dbn239-playing-wide{display:flex;gap:8px;align-items:baseline;min-height:17px;margin:4px 0}
#${ROOT_ID} .dbn239-playing-wide .dbn239-playing-label{flex:none;font-size:10px}
#${ROOT_ID} .dbn239-playing-wide .dbn239-playing-text{font-size:13px;flex:1}
@media(max-width:600px){
    #${ROOT_ID} .dbn239-playing-wide{display:grid;grid-template-columns:minmax(0,1fr);gap:2px;min-height:40px;align-items:start}
}
/* V244 — static live favorite activity, independent of the search scope. */
#${ROOT_ID} .dbn235-favorites{min-height:42px!important;gap:6px}
#${ROOT_ID} .dbn244-favorites-copy{display:grid;gap:1px;align-content:center;justify-items:start;min-width:0;text-align:left}
#${ROOT_ID} .dbn244-favorites-activity{display:block;min-width:0;font:800 10px/12px Arial,sans-serif;letter-spacing:0;color:#503516;white-space:nowrap}
#${ROOT_ID} .dbn244-favorites-activity[data-activity="active"]{color:#174729}
#${ROOT_ID} .dbn244-favorites-activity[data-activity="unknown"]{color:#644b32}
#${ROOT_ID} .dbn235-favorites[data-new-active="true"]{border-color:#96e9ad!important;box-shadow:0 0 0 1px #428950,0 0 10px rgba(65,194,102,.35),inset 0 1px 0 rgba(255,255,255,.65)!important}
#${ROOT_ID} .dbn235-favorites[data-new-active="true"] .dbn244-favorites-activity{color:#174729}
#${ROOT_ID} .dbn244-active-filter[hidden]{display:none!important}
#${ROOT_ID} .dbn244-active-filter{box-sizing:border-box!important;display:inline-flex;align-items:center;justify-content:center;min-height:25px!important;margin:0!important;padding:3px 8px!important;border:1px solid #46785b!important;background:#20372a!important;color:#c6efcf!important;border-radius:4px!important;font:800 11px/15px Arial,sans-serif!important;cursor:pointer;white-space:nowrap;text-shadow:none!important;box-shadow:none!important;transition:none!important;animation:none!important}
#${ROOT_ID} .dbn244-active-filter:hover,#${ROOT_ID} .dbn244-active-filter[aria-pressed="true"]{background:#285c3c!important;border-color:#8cdea3!important;color:#edfff1!important}
#${ROOT_ID} .dbn244-active-filter:focus-visible{outline:2px solid #b7f5c8!important;outline-offset:2px!important}
#${ROOT_ID} .dbn233-search-count[data-new-active="true"]{border-color:#9fe6ae!important;box-shadow:0 0 5px rgba(91,206,118,.28)!important}
#${ROOT_ID} .dbn233-search-count[data-new-active="true"]:after{content:'NEW';font:900 9px/11px Arial,sans-serif;letter-spacing:.2px;color:#baf5c8;padding-left:4px;border-left:1px solid #5b986b}
@media(max-width:600px){
    #${ROOT_ID} .dbn235-favorites{gap:5px;min-height:42px!important}
    #${ROOT_ID} .dbn244-favorites-activity{font-size:9px;line-height:11px}
}
#${ROOT_ID} .dbn246-search-modes {display:flex;width:max-content;max-width:100%;flex-wrap:wrap;gap:3px;margin:0 auto 10px;padding:3px;border:1px solid #6b3035;border-radius:8px;background:#170f11;}
#${ROOT_ID} .dbn246-search-mode {font:inherit;font-size:13px;font-weight:700;letter-spacing:.2px;color:#edb9bc;background:transparent;border:1px solid transparent;padding:7px 16px;border-radius:5px;cursor:pointer;}
#${ROOT_ID} .dbn246-search-mode:hover {background:#3c1c20;color:#fff;}
#${ROOT_ID} .dbn246-search-mode[aria-pressed="true"] {color:#fff1f2;background:#762c35;border-color:#bd5c65;}
#${ROOT_ID} .dbn246-search-mode[data-mode="programs"][aria-pressed="true"] {color:#c9ffe7;background:#1d4437;border-color:#65b59a;}
#${ROOT_ID} .dbn246-search-mode:focus-visible {outline:2px solid #fff;outline-offset:2px;}
#${ROOT_ID} .dbn247-recent-programs[hidden]{display:none!important}
#${ROOT_ID} .dbn247-recent-programs{box-sizing:border-box!important;display:inline-flex;align-items:center;justify-content:center;min-height:25px;margin:0!important;padding:4px 9px!important;border:1px solid #886341!important;border-radius:4px!important;background:#2c2017!important;color:#ffdbab!important;font:800 11px/15px Arial,sans-serif!important;cursor:pointer;white-space:nowrap;text-shadow:none!important;box-shadow:none!important}
#${ROOT_ID} .dbn247-recent-programs:hover,#${ROOT_ID} .dbn247-recent-programs[aria-pressed="true"]{background:#654320!important;border-color:#e4aa59!important;color:#fff3d8!important}
#${ROOT_ID} .dbn247-recent-programs:focus-visible{outline:2px solid #ffe2b2!important;outline-offset:2px!important}
#${ROOT_ID} .dbn239-now-playing[data-changed="true"] .dbn239-playing-label{color:#ffd596;font-weight:900;letter-spacing:.05px}
#${ROOT_ID} .dbn250-watchlist{display:inline-flex;align-items:center;justify-content:center;gap:5px;flex-wrap:wrap;min-height:34px;padding:5px 9px;border:1px solid #78bda4;border-radius:5px;background:linear-gradient(135deg,#263b34,#14231e);color:#b7e7d2;font:800 12px/16px Arial,sans-serif;cursor:pointer}
#${ROOT_ID} .dbn250-watchlist:hover,#${ROOT_ID} .dbn250-watchlist[aria-pressed="true"]{background:#294d40;color:#fff;border-color:#adf1ce}
#${ROOT_ID} .dbn250-watchlist-icon{font-size:15px;line-height:16px}
#${ROOT_ID} .dbn250-watchlist-saved,#${ROOT_ID} .dbn250-watchlist-live{font-size:10px;font-weight:700;white-space:nowrap;padding:1px 5px;border-radius:4px;background:#0d1c17;border:1px solid #496c5b}
#${ROOT_ID} .dbn250-watchlist-live[data-state="matching"]{background:#b5eacc;color:#132d23;border-color:#b5eacc}
#${ROOT_ID} .dbn250-watchlist-panel{margin:8px 0;padding:9px;border:1px solid #496c5b;border-radius:6px;background:#17231f}
#${ROOT_ID} .dbn250-watchlist-panel[hidden],#${ROOT_ID} .dbn250-watchlist-note[hidden]{display:none!important}
#${ROOT_ID} .dbn250-watchlist-add{display:flex;gap:6px;align-items:stretch}
#${ROOT_ID} .dbn250-watchlist-input{flex:1;min-width:0;width:100%;background:#101915;color:#f4fff9;border:1px solid #5a806b;border-radius:4px;padding:7px 9px;font:13px/17px Arial,sans-serif}
#${ROOT_ID} .dbn250-watchlist-input::placeholder{color:#adc3b8}
#${ROOT_ID} .dbn250-watchlist-add-button{padding:6px 15px;color:#142f22;background:#b3dec8;border:1px solid #b3dec8;border-radius:4px;font-weight:800;cursor:pointer}
#${ROOT_ID} .dbn250-watchlist-list{display:flex;flex-wrap:wrap;gap:5px}
#${ROOT_ID} .dbn250-watchlist-list:not(:empty){margin-top:7px}
#${ROOT_ID} .dbn250-watchlist-term{display:inline-flex;align-items:center;gap:6px;max-width:100%;min-width:0;padding:3px 4px 3px 8px;border:1px solid #517562;border-radius:5px;background:#21372e;color:#e4f8ef;font:700 12px/16px Arial,sans-serif}
#${ROOT_ID} .dbn250-watchlist-term-name{overflow-wrap:anywhere;min-width:0}
#${ROOT_ID} .dbn250-watchlist-term-count{white-space:nowrap;color:#b4e7ce;font-size:10px}
#${ROOT_ID} .dbn250-watchlist-remove{flex:none;padding:2px 7px;min-height:26px;background:#14251c;border:1px solid #527c65;border-radius:4px;color:#e0f6eb;font:800 16px/18px Arial,sans-serif;cursor:pointer}
#${ROOT_ID} .dbn250-watchlist-remove:hover{background:#5e2a32;color:#fff}
#${ROOT_ID} .dbn250-watchlist-note{margin-top:6px;font:12px/16px Arial,sans-serif;color:#f1cf92}
#${ROOT_ID} .dbn239-now-playing[data-watchlist-match="true"]{border-left:2px solid #a6dfc1;padding-left:5px}
#${ROOT_ID} .dbn239-now-playing[data-watchlist-match="true"][data-changed="false"] .dbn239-playing-label{color:#b8e8cf;font-weight:900}
#${ROOT_ID} .dbn250-watchlist:focus-visible,#${ROOT_ID} .dbn250-watchlist-input:focus-visible,#${ROOT_ID} .dbn250-watchlist-add-button:focus-visible,#${ROOT_ID} .dbn250-watchlist-remove:focus-visible{outline:2px solid #e1f9ea;outline-offset:2px}
#${ROOT_ID} .dbn250-watchlist{box-sizing:border-box!important;min-height:35px!important;margin:0!important;text-shadow:none!important;box-shadow:none!important;transition:none!important;animation:none!important;transform:none!important}
@media(max-width:600px){
    #${ROOT_ID} .dbn250-watchlist{grid-column:1/-1;min-width:0;width:100%;padding:5px 8px!important}
    #${ROOT_ID} .dbn250-watchlist-term{max-width:100%}
}
`;
        document.head.appendChild(css);
    }

    // V233 UI state. The existing search remains collapsed until a visitor searches or browses.
    var searchRoot=null,activitySelect=null,sortSelect=null,genreSelect=null,browseButton=null,moreButton=null,liveStatus=null;
    var activityFilter='all',sortMode='match',genreFilter='all',browseOpen=false,resultLimit=MAX_RESULTS;
    var cards=new Map(),emptyNode=null;
    var audienceMap=new Map(),audienceState='pending',audienceAt=null,audienceConfirmed=false,audienceSignature=null;
    var playingMap=new Map(),playingAt=null;
    // V246: search the same validated reports that feed Now Playing, not the channel names.
    var searchMode='channels',searchModeButtons=[],programIndex=new Map();
    function normalizeProgram(text){
        return String(text||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase()
            .replace(/&/g,' and ').replace(/[^\p{L}\p{N}]+/gu,' ').replace(/\s+/g,' ').trim();
    }
    // V247: per-page observation only. A different reported title is evidence
    // of a title change, not a verified playback start. Never infer a start
    // from the first report, an absent title, or a gap in observations.
    var PROGRAM_CHANGE_WINDOW=300000,PROGRAM_CHANGE_MAX_GAP=150000,PROGRAM_TITLE_MAX_AGE=75000;
    var recentlyStartedOnly=false,recentProgramFilter=null;
    var programChanges=new Map(),programBaseline=new Map(),programBaselineAt=null,programCompared=false;
    function programIdentity(title){
        return normalizeProgram(title)||String(title||'').normalize('NFKC').toLowerCase().trim();
    }
// Identical non-cryptographic 64-bit title fingerprint in Worker and client.
// This is a bounded comparison key, not a security credential.
function programFingerprint(title){
    const normalized=String(title||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase()
        .replace(/&/g,' and ').replace(/[^\p{L}\p{N}]+/gu,' ').replace(/\s+/g,' ').trim()
        ||String(title||'').normalize('NFKC').toLowerCase().trim();
    let a=2166136261,b=0x9e3779b9;
    for(let i=0;i<normalized.length;i++){
        const c=normalized.charCodeAt(i);
        a=Math.imul(a^c,16777619);b=Math.imul(b^c,0x85ebca6b);b^=b>>>13;
    }
    return (a>>>0).toString(16).padStart(8,'0')+(b>>>0).toString(16).padStart(8,'0');
}
    // Shared snapshots ride on the existing six-minute audience history fetch.
    // They are only evidence when the currently reported local title agrees.
    var sharedProgramAt=null,sharedProgramCompared=false,sharedProgramMarks=new Map(),sharedProgramSignature=null;
    var programInvalidatedAt=new Map(),programResetAt=null;
    function sharedProgramsFresh(now){
        return sharedProgramAt!==null&&sharedProgramAt<=now+30000&&now-sharedProgramAt<PROGRAM_CHANGE_WINDOW;
    }
    function sharedRecentProgramChange(key,now){
        var mark=sharedProgramMarks.get(key),title=playingMap.get(key);
        if(!sharedProgramsFresh(now)||!mark||!title||audienceState!=='fresh'||playingAt===null||
           now-playingAt>=PROGRAM_TITLE_MAX_AGE||now-mark.at>=PROGRAM_CHANGE_WINDOW||now<mark.at||
           (programResetAt!==null&&mark.at<=programResetAt)||
           (programInvalidatedAt.has(key)&&mark.at<=programInvalidatedAt.get(key))||
           programFingerprint(title)!==mark.fingerprint)return null;
        return mark.at;
    }
    function mergeSharedProgramEvidence(now){
        // Once a shared change agrees with a fresh local title, keep that earlier
        // observation in the page's normal tracking state. This prevents a later
        // local detection from extending the five-minute lifetime.
        sharedProgramMarks.forEach(function(mark,key){
            var at=sharedRecentProgramChange(key,now);
            if(at===null)return;
            var local=programChanges.get(key);
            if(!local||local.at>=at)programChanges.set(key,{at:at,title:programIdentity(playingMap.get(key)),source:'shared'});
        });
    }
    function receiveSharedProgramChanges(payload,lastAt){
        var marks=new Map(),at=null,compared=false,valid=!!payload&&payload.version===1&&
            Number.isSafeInteger(payload.at)&&payload.at>=0&&Number.isSafeInteger(lastAt)&&payload.at<=lastAt&&
            payload.at<=Date.now()+30000&&typeof payload.compared==='boolean'&&Array.isArray(payload.entries)&&payload.entries.length<=97;
        if(valid){
            var seen=new Set();
            valid=payload.entries.every(function(e){
                if(!Array.isArray(e)||e.length!==3||!recentRoster.has(e[0])||seen.has(e[0])||typeof e[1]!=='string'||!(/^[0-9a-f]{16}$/).test(e[1])||
                   (e[2]!==null&&(!Number.isSafeInteger(e[2])||e[2]<0||e[2]>payload.at||payload.at-e[2]>=PROGRAM_CHANGE_WINDOW)))return false;
                seen.add(e[0]);if(e[2]!==null)marks.set(e[0],{fingerprint:e[1],at:e[2]});return true;
            });
        }
        if(valid){
            at=payload.at;compared=payload.compared;
            if(sharedProgramAt!==null&&at<sharedProgramAt)return;
        }else marks.clear();
        var signature=JSON.stringify([at,compared,Array.from(marks.entries())]);
        if(signature===sharedProgramSignature)return;
        sharedProgramSignature=signature;sharedProgramAt=at;sharedProgramCompared=compared;sharedProgramMarks=marks;
        renderResults();
    }
    window.__DBNSharedProgramChangesV249=receiveSharedProgramChanges;
    function programClock(){return Math.max(Date.now(),playingAt||0);}
    function localRecentProgramChange(key,now){
        var mark=programChanges.get(key),title=playingMap.get(key);
        if(!mark||!title||audienceState!=='fresh'||playingAt===null||
            now-playingAt>=PROGRAM_TITLE_MAX_AGE||now-mark.at>=PROGRAM_CHANGE_WINDOW||
            now<mark.at||programIdentity(title)!==mark.title)return null;
        return mark.at;
    }
    function recentProgramChange(key,now){
        var local=localRecentProgramChange(key,now),shared=sharedRecentProgramChange(key,now);
        return local===null?shared:shared===null?local:Math.min(local,shared);
    }
    function recentProgramCount(now){
        var count=0;
        playingMap.forEach(function(title,key){if(recentProgramChange(key,now)!==null)count++;});
        return count;
    }
    function sharedProgramCount(now){
        var count=0;
        sharedProgramMarks.forEach(function(mark,key){if(sharedRecentProgramChange(key,now)!==null)count++;});
        return count;
    }
    function trackProgramChanges(program){
        var at=program.at,next=new Map(),previous=programBaselineAt;
        if(at===null||!program.map.size||Date.now()-at>=PROGRAM_TITLE_MAX_AGE){
            if(previous!==null)programResetAt=Math.max(Date.now(),previous,programResetAt||0);
            programChanges.clear();programBaseline.clear();programBaselineAt=null;programCompared=false;return;
        }
        program.map.forEach(function(title,key){next.set(key,programIdentity(title));});
        if(previous!==null&&at<previous){
            // An older report cannot establish a new change or a reliable baseline.
            if(previous!==null)programResetAt=Math.max(Date.now(),previous,programResetAt||0);
            programChanges.clear();programBaseline.clear();programBaselineAt=null;programCompared=false;return;
        }
        if(previous===null||at-previous>PROGRAM_CHANGE_MAX_GAP){
            if(previous!==null)programResetAt=Math.max(previous,programResetAt||0);
            programChanges.clear();programBaseline=next;programBaselineAt=at;programCompared=false;return;
        }
        if(at===previous){
            // Confirmation or title corrections to the same source timestamp
            // do not count as a new observation. Conflicting/missing keys lose
            // their baseline until another fresh report arrives.
            programBaseline.forEach(function(title,key){
                if(next.get(key)!==title){programBaseline.delete(key);programChanges.delete(key);programInvalidatedAt.set(key,at);}
            });
            return;
        }
        var comparable=0;
        programBaseline.forEach(function(title,key){
            if(!next.has(key))programInvalidatedAt.set(key,at);
            else if(next.get(key)!==title)programInvalidatedAt.set(key,previous);
        });
        next.forEach(function(title,key){
            if(!programBaseline.has(key)){
                programChanges.delete(key);return;
            }
            comparable++;
            if(programBaseline.get(key)!==title)programChanges.set(key,{at:at,title:title});
        });
        programChanges.forEach(function(mark,key){
            if(!next.has(key)||next.get(key)!==mark.title||Math.max(Date.now(),at)-mark.at>=PROGRAM_CHANGE_WINDOW)
                programChanges.delete(key);
        });
        programCompared=comparable>0;
        programBaseline=next;programBaselineAt=at;
    }
    function recentProgramEmpty(){
        var sharedReady=sharedProgramsFresh(programClock())&&sharedProgramCompared;
        if(!programCompared&&!sharedReady)return 'Waiting for two recent directory title checks to compare (shared or local). The first check establishes a baseline; it does not establish when playback began.';
        if(!recentProgramCount(programClock()))return sharedReady?'No matching program title changes detected in the last 5 minutes. Shared directory history and this page are checked.':'No program title changes detected in the last 5 minutes since this page opened. Leave Recently Started selected to watch for changes.';
        return 'No recently changed program titles match your search and filters.';
    }
    function programChangeLabel(at,now){
        var minutes=Math.floor(Math.max(0,now-at)/60000);
        return minutes<1?'Now playing · title just changed':'Now playing · title changed ~'+minutes+'m ago';
    }
    function searchQuery(text){return searchMode==='programs'?normalizeProgram(text):normalize(text);}
    function matchesSearchWords(item,words){
        if(searchMode==='programs'){
            var key=item.room.toLowerCase();
            if(audienceState!=='fresh'||!programIndex.has(key)||recentlyStartedOnly&&recentProgramChange(key,programClock())===null)return false;
            var title=programIndex.get(key);
            return words.every(function(word){return title.indexOf(word)!==-1;});
        }
        return words.every(function(word){return item.search.indexOf(word)!==-1;});
    }
    function programUnavailable(){return audienceState!=='fresh'||programIndex.size===0;}
    function updateSearchMode(){
        searchModeButtons.forEach(function(entry){searchAttr(entry.button,'aria-pressed',String(entry.mode===searchMode));});
        var programs=searchMode==='programs';
        searchHidden(recentProgramFilter,!programs);
        searchAttr(recentProgramFilter,'aria-pressed',String(programs&&recentlyStartedOnly));
        var placeholder=programs?'Search a movie, show or episode title…':'Try horror, comedy, sports, Slasher TV...';
        if(input.placeholder!==placeholder)input.placeholder=placeholder;
        searchAttr(input,'aria-label',programs?'Search currently reported program titles':'Search DBN channels by name or genre');
        searchText(counter,programs?'Search currently reported program titles · '+(audienceState==='pending'?'waiting for directory':programIndex.size+' of '+recentRoster.size+' channels reporting titles'):'Search '+channels.length+' DBN channels by name or genre');
    }
    function setSearchMode(mode){
        if(watchlistOnly&&mode==='channels'){leaveScope(false);}
        if(mode===searchMode)return;
        searchMode=mode;if(mode!=='programs')recentlyStartedOnly=false;resultLimit=MAX_RESULTS;renderResults();
    }
    var numberFormat=new Intl.NumberFormat();
    var genres=[
        {id:'all',label:'All genres',terms:[]},
        {id:'action',label:'Action / adventure',terms:['action','adventure','martial arts','superhero','stunts']},
        {id:'animation',label:'Animation / cartoons',terms:['animation','animated','anime','cartoon','cartoons','toons']},
        {id:'comedy',label:'Comedy',terms:['comedy','comedies','sitcom','funny','humor','satire','parody','standup','stand up']},
        {id:'documentary',label:'Documentary / history',terms:['documentary','documentaries','history','educational','nonfiction','nature']},
        {id:'drama',label:'Drama',terms:['drama','romance','relationships','soap opera','romantic']},
        {id:'gaming',label:'Gaming',terms:['gaming','video games','esports','gameplay']},
        {id:'horror',label:'Horror',terms:['horror','scary','slasher','haunting','ghost','spooky','terror','halloween','zombie','vampire']},
        {id:'family',label:'Kids / family',terms:['kids','family','children','childrens','childhood']},
        {id:'music',label:'Music',terms:['music','concert','concerts','songs','metal','jazz','rock','music videos']},
        {id:'mystery',label:'Mystery / crime',terms:['mystery','crime','detective','suspense','thriller','whodunit']},
        {id:'classic',label:'Retro / classics',terms:['classic','retro','vintage','nostalgia','oldies','nostalgic']},
        {id:'sci-fi',label:'Sci-fi / fantasy',terms:['sci fi','scifi','science fiction','space','fantasy','futuristic','cyberpunk','alien']},
        {id:'sports',label:'Sports',terms:['sports','sport','athletics','football','baseball','basketball','soccer','hockey','tennis','wrestling','boxing','racing']}
    ];
    var quickGenres=[['Horror','horror'],['Comedy','comedy'],['Action','action'],['Sci-Fi','sci-fi'],['Sports','sports'],['Cartoons','animation']];
    var lastMatches=0,lastVisible=0;
    function searchText(node,value){if(node&&node.textContent!==value)node.textContent=value;}
    function searchAttr(node,key,value){if(node&&node.getAttribute(key)!==value)node.setAttribute(key,value);}
    function searchHidden(node,hidden){if(node&&node.hidden!==hidden)node.hidden=hidden;}
    function makeSearchNode(tag,cls,text,parent){
        var node=document.createElement(tag);
        if(cls)node.className=cls;
        if(text)node.textContent=text;
        if(parent)parent.appendChild(node);
        return node;
    }
    // V250: private program keyword watchlist. No new network calls or identity.
    var WATCHLIST_KEY='dbnNetworkProgramWatchlistV1',WATCHLIST_MAX=25,watchlistOnly=false;
    var watchlistTerms=new Map(),watchlistStorageState='local',watchlistStorageRaw=undefined,watchlistNotice='',watchlistAction='';
    var watchlistButton=null,watchlistSavedBadge=null,watchlistLiveBadge=null,watchlistPanel=null,watchlistInput=null,watchlistList=null,watchlistNote=null;
    var watchlistRows=new Map(),watchlistMatchMap=new Map(),watchlistCounts=new Map(),watchlistIndexRef=null,watchlistTermRef=null,watchlistReadyRef=false;
    function cleanWatchlistTerm(value){
        if(typeof value!=='string')return null;
        var label=value.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim();
        if(label.length>80)return null;
        var key=normalizeProgram(label);
        return key.length>=2?{key:key,label:label}:null;
    }
    function decodeWatchlist(raw){
        var terms=new Map();
        if(raw===null)return terms;
        if(typeof raw!=='string'||raw.length>12000)return null;
        try{
            var data=JSON.parse(raw);
            if(!data||data.version!==1||!Array.isArray(data.terms)||data.terms.length>WATCHLIST_MAX)return null;
            for(var i=0;i<data.terms.length;i++){
                var term=cleanWatchlistTerm(data.terms[i]);
                if(!term)return null;
                if(!terms.has(term.key))terms.set(term.key,term.label);
            }
            return terms;
        }catch(_){return null;}
    }
    function readWatchlist(){
        if(watchlistStorageState==='session')return false;
        var raw;
        try{raw=window.localStorage.getItem(WATCHLIST_KEY);}
        catch(_){watchlistStorageState='session';watchlistNotice='Watchlist storage is blocked. Changes will last only on this page.';return true;}
        if(raw===watchlistStorageRaw)return false;
        watchlistStorageRaw=raw;
        var terms=decodeWatchlist(raw);
        if(!terms){watchlistStorageState='invalid';watchlistNotice='Saved watchlist could not be read. Adding or removing a term will replace the unreadable data.';return true;}
        watchlistTerms=terms;watchlistStorageState='local';watchlistNotice='';return true;
    }
    function saveWatchlist(){
        if(watchlistStorageState==='session')return;
        var raw=JSON.stringify({version:1,terms:Array.from(watchlistTerms.values())});
        try{window.localStorage.setItem(WATCHLIST_KEY,raw);watchlistStorageRaw=raw;watchlistStorageState='local';watchlistNotice='';}
        catch(_){watchlistStorageState='session';watchlistNotice='Watchlist could not be saved. Changes will last only on this page.';}
    }
    function syncWatchlistViews(){if(readWatchlist())renderResults();}
    function watchlistReady(){
        return audienceState==='fresh'&&playingAt!==null&&programClock()-playingAt<PROGRAM_TITLE_MAX_AGE&&programIndex.size>0;
    }
    function refreshWatchlistIndex(){
        var ready=watchlistReady();
        if(watchlistIndexRef===programIndex&&watchlistTermRef===watchlistTerms&&watchlistReadyRef===ready)return;
        watchlistIndexRef=programIndex;watchlistTermRef=watchlistTerms;watchlistReadyRef=ready;
        watchlistMatchMap=new Map();watchlistCounts=new Map();
        watchlistTerms.forEach(function(label,key){watchlistCounts.set(key,0);});
        if(!ready||!watchlistTerms.size)return;
        programIndex.forEach(function(title,room){
            var matches=[],padded=' '+title+' ';
            watchlistTerms.forEach(function(label,key){
                if(padded.indexOf(' '+key+' ')!==-1){matches.push(label);watchlistCounts.set(key,watchlistCounts.get(key)+1);}
            });
            if(matches.length)watchlistMatchMap.set(room,matches);
        });
    }
    function watchlistMatches(room){
        refreshWatchlistIndex();
        return watchlistMatchMap.get(room)||[];
    }
    function addWatchlistTerm(){
        readWatchlist();
        var term=cleanWatchlistTerm(watchlistInput.value);
        if(!term)watchlistAction='Enter a title keyword or phrase (2–80 characters).';
        else if(watchlistTerms.has(term.key))watchlistAction='That phrase is already saved.';
        else if(watchlistTerms.size>=WATCHLIST_MAX)watchlistAction='Your watchlist is full (25 terms). Remove one to add another.';
        else{
            watchlistTerms=new Map(watchlistTerms);watchlistTerms.set(term.key,term.label);saveWatchlist();
            watchlistInput.value='';watchlistAction='';resultLimit=MAX_RESULTS;
        }
        renderResults();searchFocus(watchlistInput);
    }
    function removeWatchlistTerm(key){
        readWatchlist();
        if(watchlistTerms.has(key)){
            watchlistTerms=new Map(watchlistTerms);watchlistTerms.delete(key);saveWatchlist();resultLimit=MAX_RESULTS;
        }
        watchlistAction='';renderResults();searchFocus(watchlistInput);
    }
    function makeWatchlistButton(parent){
        watchlistButton=makeSearchNode('button','dbn250-watchlist','',parent);watchlistButton.type='button';
        makeSearchNode('span','dbn250-watchlist-icon','＋',watchlistButton).setAttribute('aria-hidden','true');
        makeSearchNode('span','dbn250-watchlist-label','Watchlist',watchlistButton);
        watchlistSavedBadge=makeSearchNode('span','dbn250-watchlist-saved','0 saved',watchlistButton);
        watchlistLiveBadge=makeSearchNode('span','dbn250-watchlist-live','0 airing',watchlistButton);
        watchlistButton.setAttribute('aria-controls',ROOT_ID+'-watchlist');
        watchlistButton.addEventListener('click',function(){
            readWatchlist();
            if(surpriseOpen){closeSurprise(false);if(watchlistOnly){renderResults();return;}}
            if(watchlistOnly)leaveScope(false);else enterScope('watchlist');
        });
    }
    function makeWatchlistPanel(parent){
        watchlistPanel=makeSearchNode('section','dbn250-watchlist-panel','',parent);watchlistPanel.id=ROOT_ID+'-watchlist';watchlistPanel.hidden=true;
        watchlistPanel.setAttribute('aria-label','Manage your program watchlist');
        var row=makeSearchNode('div','dbn250-watchlist-add','',watchlistPanel);
        watchlistInput=makeSearchNode('input','dbn250-watchlist-input','',row);
        watchlistInput.type='text';watchlistInput.maxLength=80;watchlistInput.placeholder='Save a show, movie or title keyword…';
        watchlistInput.setAttribute('aria-label','Program title keyword or phrase');watchlistInput.setAttribute('autocomplete','off');
        var add=makeSearchNode('button','dbn250-watchlist-add-button','Add',row);add.type='button';
        add.addEventListener('click',addWatchlistTerm);
        watchlistInput.addEventListener('keydown',function(event){if(event.key==='Enter'){event.preventDefault();addWatchlistTerm();}});
        watchlistList=makeSearchNode('div','dbn250-watchlist-list','',watchlistPanel);
        watchlistNote=makeSearchNode('div','dbn250-watchlist-note','',watchlistPanel);watchlistNote.setAttribute('role','status');watchlistNote.hidden=true;
    }
    function updateWatchlistView(){
        if(!watchlistButton||!watchlistPanel)return;
        refreshWatchlistIndex();
        var open=watchlistOnly&&!surpriseOpen,ready=watchlistReadyRef;
        var airing=watchlistTerms.size&&!ready?'— airing':watchlistMatchMap.size+' airing';
        searchText(watchlistSavedBadge,watchlistTerms.size+' saved');searchText(watchlistLiveBadge,airing);
        searchAttr(watchlistButton,'aria-pressed',String(open));searchAttr(watchlistButton,'aria-expanded',String(open));
        searchAttr(watchlistButton,'title','Saved title phrases in this browser. '+(watchlistTerms.size&&!ready?'Fresh program reports unavailable.':watchlistMatchMap.size+' distinct channels with matching reported titles.'));
        searchAttr(watchlistLiveBadge,'data-state',ready&&watchlistMatchMap.size?'matching':'idle');
        searchHidden(watchlistPanel,!open);
        if(!open)return;
        watchlistRows.forEach(function(row,key){
            if(!watchlistTerms.has(key)){
                var focused=row.root.contains(document.activeElement);row.root.remove();watchlistRows.delete(key);if(focused)searchFocus(watchlistInput);
            }
        });
        var previous=null;
        watchlistTerms.forEach(function(label,key){
            var row=watchlistRows.get(key);
            if(!row){
                var root=makeSearchNode('div','dbn250-watchlist-term','');
                var name=makeSearchNode('span','dbn250-watchlist-term-name','',root),count=makeSearchNode('span','dbn250-watchlist-term-count','',root);
                var remove=makeSearchNode('button','dbn250-watchlist-remove','×',root);remove.type='button';
                remove.addEventListener('click',function(){removeWatchlistTerm(key);});
                row={root:root,name:name,count:count,remove:remove};watchlistRows.set(key,row);
            }
            searchText(row.name,label);
            var n=watchlistCounts.get(key)||0;
            searchText(row.count,ready?n+(n===1?' match':' matches'):'—');
            searchAttr(row.count,'title',ready?'Channels with matching reported titles':'Waiting for fresh program titles');
            searchAttr(row.remove,'aria-label','Remove '+label+' from watchlist');searchAttr(row.remove,'title','Remove '+label);
            var anchor=previous?previous.nextElementSibling:watchlistList.firstElementChild;
            if(row.root!==anchor)watchlistList.insertBefore(row.root,anchor||null);
            previous=row.root;
        });
        var note=[watchlistAction,watchlistNotice].filter(Boolean).join(' ');
        searchText(watchlistNote,note);searchHidden(watchlistNote,!note);
    }

    // V235: private, same-origin favorites. Only normalized room IDs are stored.
    // No account identity, counts, visit history, network calls or shared server data.
    var FAVORITES_KEY='dbnNetworkPersonalFavoritesV1',FAVORITES_MAX=256;
    var favoriteKeys=new Set(),favoriteStorageState='local',favoriteStorageRaw=undefined,favoriteNotice='';
    var favoritesOnly=false,priorSearch=null,favoritesButton=null,favoritesCountBadge=null,favoritesNote=null;
    function favoriteRoomKey(room){
        return typeof room==='string'&&/^[a-z0-9_-]{1,128}$/i.test(room)?room.toLowerCase():null;
    }
    function decodeFavorites(raw){
        if(raw===null)return new Set();
        if(typeof raw!=='string'||raw.length>40000)throw Error('Invalid saved favorites');
        var data=JSON.parse(raw);
        if(!data||data.version!==1||!Array.isArray(data.rooms)||data.rooms.length>FAVORITES_MAX)throw Error('Invalid saved favorites');
        var next=new Set();
        data.rooms.forEach(function(room){
            var key=favoriteRoomKey(room);
            if(!key)throw Error('Invalid saved favorite room');
            next.add(key);
        });
        return next;
    }
    function readFavorites(){
        // If saving is blocked, retain this page's selections instead of
        // replacing them with an older local copy when the tab regains focus.
        if(favoriteStorageState==='session')return false;
        var raw;
        try{raw=window.localStorage.getItem(FAVORITES_KEY);}
        catch(_){
            favoriteStorageState='session';favoriteNotice='Favorites are available for this page only. Browser storage is unavailable.';
            return true;
        }
        if(raw===favoriteStorageRaw&&favoriteStorageState==='local')return false;
        try{
            var parsed=decodeFavorites(raw);
            var changed=raw!==favoriteStorageRaw||favoriteStorageState!=='local';
            favoriteKeys=parsed;favoriteStorageRaw=raw;favoriteStorageState='local';favoriteNotice='';
            return changed;
        }catch(_){
            // Keep the last valid in-memory list. Never erase malformed data
            // on page load; an intentional favorite edit saves a valid list.
            favoriteStorageState='invalid';favoriteNotice='Saved favorites could not be read. Adding or removing a favorite will save a new list.';
            return true;
        }
    }
    function saveFavorites(){
        var raw=JSON.stringify({version:1,rooms:Array.from(favoriteKeys).sort()});
        try{
            window.localStorage.setItem(FAVORITES_KEY,raw);
            favoriteStorageRaw=raw;favoriteStorageState='local';favoriteNotice='';
        }catch(_){
            favoriteStorageState='session';
            favoriteNotice='Favorites are available for this page only. Browser storage could not save them.';
        }
    }
    function toggleFavorite(room){
        var key=favoriteRoomKey(room);
        if(!key||(!channels.some(function(item){return favoriteRoomKey(item.room)===key;})&&!recentKeys.includes(key)&&!recentRoster.has(key)))return;
        // Re-read just before a write to merge changes made in other open DBN tabs.
        readFavorites();
        if(favoriteKeys.has(key))favoriteKeys.delete(key);
        else if(favoriteKeys.size<FAVORITES_MAX)favoriteKeys.add(key);
        else{
            favoriteNotice='Favorites list is full. Remove a favorite before adding another.';
            renderResults();return;
        }
        saveFavorites();renderResults();
    }
    function syncFavoriteViews(){
        if(readFavorites())renderResults();
    }
    function favoriteCatalog(){
        var saved=channels.filter(function(item){return favoriteKeys.has(favoriteRoomKey(item.room));});
        var present=new Set(saved.map(function(item){return favoriteRoomKey(item.room);}));
        var missing=Array.from(favoriteKeys).filter(function(key){return recentRoster.has(key)&&!present.has(key);});
        return saved.concat(rosterCatalog(missing));
    }
    function favoriteAvailability(){
        var listed=0;
        listed=favoriteCatalog().length;
        return {total:favoriteKeys.size,listed:listed,missing:Math.max(0,favoriteKeys.size-listed)};
    }
    // Newly active markers are page-local, from consecutive fresh directory snapshots.
    // Do not assume that missing/unknown means inactive. Do not send alerts or store counts.
    var FAVORITE_NEW_MS=300000,FAVORITE_TRANSITION_GAP_MS=150000;
    var newlyActiveFavorites=new Map(),favoriteActivityBadge=null,favoriteActiveFilter=null;
    function trackFavoriteActivity(packet,next){
        if(packet.state!=='fresh'){
            newlyActiveFavorites.clear();return;
        }
        var elapsed=audienceAt===null?null:packet.at-audienceAt;
        if(audienceState!=='fresh'||elapsed===null||elapsed<0||elapsed>FAVORITE_TRANSITION_GAP_MS){
            newlyActiveFavorites.clear();return;
        }
        if(elapsed===0)return; // Title-only or confirmation update, not a new sampling minute.
        if(!audienceConfirmed)return;
        favoriteKeys.forEach(function(key){
            if(audienceMap.get(key)===0&&Number.isSafeInteger(next.get(key))&&next.get(key)>0)
                newlyActiveFavorites.set(key,packet.at);
        });
    }
    function favoriteActivitySummary(){
        var active=0,inactive=0,newCount=0,available=new Set(),at=Math.max(Date.now(),audienceAt||0);
        favoriteCatalog().forEach(function(item){
            var key=favoriteRoomKey(item.room);
            if(!favoriteKeys.has(key)||available.has(key))return;
            available.add(key);
            var count=liveCount(item);
            if(count===0)inactive++;
            else if(count!==null&&count>0)active++;
        });
        newlyActiveFavorites.forEach(function(mark,key){
            var count=audienceState==='fresh'?audienceMap.get(key):null;
            if(!favoriteKeys.has(key)||!available.has(key)||!(count>0)||at-mark>=FAVORITE_NEW_MS)
                newlyActiveFavorites.delete(key);
            else newCount++;
        });
        return {active:active,inactive:inactive,unknown:Math.max(0,favoriteKeys.size-active-inactive),newCount:newCount};
    }

    function updateFavoritesView(){
        if(!favoritesButton)return;
        var info=favoriteActivitySummary();
        searchText(favoritesCountBadge,String(favoriteKeys.size));
        var summary=info.active+' active'+(info.newCount?' · NEW':'');
        if(favoriteKeys.size&&info.active===0&&info.unknown)summary=audienceState==='fresh'?'0 reported':'— active';
        searchText(favoriteActivityBadge,summary);
        searchAttr(favoriteActivityBadge,'data-activity',info.active?'active':info.unknown?'unknown':'inactive');
        searchAttr(favoritesButton,'data-new-active',String(info.newCount>0));
        searchHidden(favoriteActiveFilter,!favoritesOnly||surpriseOpen);
        searchAttr(favoriteActiveFilter,'aria-pressed',String(favoritesOnly&&!surpriseOpen&&activityFilter==='active'));
        searchAttr(favoritesButton,'aria-pressed',String(favoritesOnly&&!surpriseOpen));
        var description=info.active+' reported active, '+info.inactive+' reported inactive, '+info.unknown+' unknown'+(info.newCount?', '+info.newCount+' newly active':'');
        searchAttr(favoritesButton,'aria-label',(favoritesOnly&&!surpriseOpen?'Exit':'Open')+' Favorites, '+favoriteKeys.size+' saved '+(favoriteKeys.size===1?'channel':'channels')+'. '+description);
        searchAttr(favoritesButton,'title','Your saved channels in this browser: '+description+'. Click to '+(favoritesOnly&&!surpriseOpen?'return to channel search.':'browse favorites.'));
        searchHidden(favoritesNote,!favoriteNotice);searchText(favoritesNote,favoriteNotice);
    }
    function updateFavoriteStar(card,item){
        var saved=favoriteKeys.has(favoriteRoomKey(item.room));
        var label=(saved?'Remove ':'Add ')+item.name+(saved?' from favorites':' to favorites');
        searchText(card.star,saved?'★':'☆');
        searchAttr(card.star,'aria-pressed',String(saved));searchAttr(card.star,'data-saved',String(saved));
        searchAttr(card.star,'aria-label',label);searchAttr(card.star,'title',label);
    }
    function applySearchSelects(){
        activitySelect.value=activityFilter;genreSelect.value=genreFilter;sortSelect.value=sortMode;
        searchText(sortSelect.children[0],recentOnly?'Most recent':'Best match');
    }
    function enterScope(scope){
        if((scope==='favorites'&&favoritesOnly)||(scope==='recent'&&recentOnly)||(scope==='watchlist'&&watchlistOnly))return;
        if(!favoritesOnly&&!recentOnly&&!watchlistOnly)priorSearch={query:input.value,activity:activityFilter,genre:genreFilter,sort:sortMode,open:browseOpen,limit:resultLimit,mode:searchMode,recentlyStarted:recentlyStartedOnly};
        favoritesOnly=scope==='favorites';recentOnly=scope==='recent';watchlistOnly=scope==='watchlist';watchlistAction='';
        input.value='';searchMode=watchlistOnly?'programs':'channels';recentlyStartedOnly=false;activityFilter='all';genreFilter='all';sortMode='match';browseOpen=true;resultLimit=MAX_RESULTS;
        applySearchSelects();renderResults();
    }
    function leaveScope(forceOpen){
        if(!favoritesOnly&&!recentOnly&&!watchlistOnly)return;
        var prior=priorSearch;
        favoritesOnly=false;recentOnly=false;watchlistOnly=false;priorSearch=null;
        if(prior){
            input.value=prior.query;searchMode=prior.mode||'channels';recentlyStartedOnly=searchMode==='programs'&&!!prior.recentlyStarted;activityFilter=prior.activity;genreFilter=prior.genre;sortMode=prior.sort;
            browseOpen=forceOpen||prior.open;resultLimit=prior.limit;
        }else{searchMode='channels';recentlyStartedOnly=false;browseOpen=!!forceOpen;resultLimit=MAX_RESULTS;}
        applySearchSelects();renderResults();
    }
    function enterFavorites(){enterScope('favorites');}
    function leaveFavorites(forceOpen){if(favoritesOnly)leaveScope(forceOpen);}
    function scopeFocus(){return watchlistOnly?watchlistButton:recentOnly?recentButton:favoritesOnly?favoritesButton:activitySelect;}

    // V237: only actual visits to the confirmed DBN roster are remembered.
    // The roster is generated from the dashboard's canonical list at build time.
    var RECENT_KEY='dbnNetworkRecentChannelsV1',RECENT_LIMIT=5;
    var recentRoster=new Map(["Non-Stop-Action","24-7-Comedy","Gore-and-More","Ed-Wood","So-Bad-They-Are-Good","TheAsylumMovies","The-Breenverse","Joe-Bob-Briggs","hammer-horror","SlasherTV","Kaiju-Central","troma-entertainment","Sanford-and-Son","reno-911","The-Sopranos","Workaholics","Sketch-Comedy","Back-When-Mtv-Was-Cool","The-Whitest-Kids-U-Know","ColumboTV","30-Rock","Classic-Trailer-Park-Boys","Classic-Nickelodeon","SaturdayMorningCartoonsChannel","Classic-TV","classic-tv-2","Classic-TV-3","Best-of-SNL","Tales-From-The-Crypt","The-Muppets","Nothing-But-Commercials","Its-Always-Sunny","Trailer-Park-Boys-Channel","Malcolm-in-the-Middle","The-Office","Married-with-Children","Twilight-Zone","arrested-development","Fox-Kids-Channel","i-love-lucy","breaking-bad","Better-Call-Saul","gilligans-island","whose-line-is-it-anyway","kids-in-the-hall","Sliders","Disney-Channel-Classic","TheX-Files","Twin-Peaks-Show","Eastbound-and-Down","Star-Trek-TNG","Doctor-Who-Classic","spike-tv-man-cave","madTV","True-Detective","Joe-Pera-Talks-With-You","Family-Guy-Show","AnimeForAdults","South-Park-Show","crayon-shin-chan","Best-of-Nick-Toons","LooneyTunesChannel","spongebob-squarepants","BeavisandButt-Head","ren-and-stimpy","futurama-show","king-of-the-hill","Bobs-Burgers","Treehouse-Of-Horror","Classic-Simpsons","The-Simpsons","Animation-For-Adults","Classic-Spongebob","CartoonNetworkChannel","Hanna-Barbera","Regular-Show","the-cleveland-show","Hey-Arnold","Home-Movies","ed-edd-n-eddy","RickandMortyTV","Best-of-Adult-Swim","Attack-on-Titan-Channel","phineas-and-ferb","Dragon-Ball-Z","American-Dad","Uncensored-Family-Guy","Tom-and-Jerry","Archer-Show","Aqua-Teen-Hunger-Force-Show","Dr-Katz-Professional-Therapist","Metal-Maniacs","Jackass-TV","The-3-Stooges","Spider-Man-Channel","Cinco-Cinema-Experience","Anthology-Horror"].map(function(room){return [room.toLowerCase(),room];}));
    var recentKeys=[],recentStorageState='local',recentStorageRaw=undefined,recentNotice='';
    var recentOnly=false,recentButton=null,recentCountBadge=null,recentClear=null,recentNote=null;
    function currentRecentRoom(){
        try{
            if(!['cytu.be','www.cytu.be'].includes(new URL(location.origin).hostname.toLowerCase())||
                !/^\/r\/[^/?#]+\/?$/i.test(location.pathname))return null;
            var key=favoriteRoomKey(channelRoom(location.pathname));
            return key&&recentRoster.has(key)?key:null;
        }catch(_){return null;}
    }
    function decodeRecent(raw){
        if(raw===null)return [];
        if(typeof raw!=='string'||raw.length>4096)throw Error('Invalid recently visited history');
        var data=JSON.parse(raw);
        if(!data||data.version!==1||!Array.isArray(data.rooms)||data.rooms.length>RECENT_LIMIT)throw Error('Invalid recently visited history');
        var next=[];
        data.rooms.forEach(function(room){
            var key=favoriteRoomKey(room);
            if(!key)throw Error('Invalid recent room');
            // Never link or count a room outside the current confirmed DBN roster.
            if(recentRoster.has(key)&&!next.includes(key))next.push(key);
        });
        return next;
    }
    function readRecent(){
        if(recentStorageState==='session')return false;
        var raw;
        try{raw=window.localStorage.getItem(RECENT_KEY);}
        catch(_){
            recentStorageState='session';recentNotice='Recent history is available on this page only. Browser storage is unavailable.';
            return true;
        }
        if(raw===recentStorageRaw&&recentStorageState==='local')return false;
        try{
            var parsed=decodeRecent(raw);
            var changed=raw!==recentStorageRaw||recentStorageState!=='local';
            recentKeys=parsed;recentStorageRaw=raw;recentStorageState='local';recentNotice='';
            return changed;
        }catch(_){
            recentStorageState='invalid';recentNotice='Saved recent history could not be read. Clear it to start again.';
            return true;
        }
    }
    function saveRecent(){
        var raw=JSON.stringify({version:1,rooms:recentKeys});
        try{
            window.localStorage.setItem(RECENT_KEY,raw);
            recentStorageRaw=raw;recentStorageState='local';recentNotice='';
        }catch(_){
            recentStorageState='session';recentNotice='Recent history is available on this page only. Browser storage could not save it.';
        }
    }
    function rememberRecentVisit(){
        var changed=readRecent(),key=currentRecentRoom();
        // This is called on an actual page load or a restored navigation, never
        // a carousel click, viewer count update, tab focus, or MOTD refresh.
        if(!key||recentKeys[0]===key)return changed;
        recentKeys=[key].concat(recentKeys.filter(function(k){return k!==key;})).slice(0,RECENT_LIMIT);
        saveRecent();return true;
    }
    function syncRecentViews(){if(readRecent())renderResults();}
    function clearRecentHistory(){
        recentKeys=[];
        try{
            window.localStorage.removeItem(RECENT_KEY);
            recentStorageRaw=null;recentStorageState='local';recentNotice='';
        }catch(_){
            recentStorageState='session';
            recentNotice='This page’s history is cleared, but browser storage could not be cleared. Use your browser’s site data settings to remove it.';
        }
        renderResults();searchFocus(recentButton);
    }
    function updateRecentView(){
        if(!recentButton)return;
        searchText(recentCountBadge,String(recentKeys.length));
        searchAttr(recentButton,'aria-pressed',String(recentOnly&&!surpriseOpen));
        searchAttr(recentButton,'aria-label',(recentOnly&&!surpriseOpen?'Exit':'Open')+' Recently visited, '+recentKeys.length+' '+(recentKeys.length===1?'channel':'channels'));
        searchAttr(recentButton,'title','Your last five distinct DBN channel visits in this browser.');
        searchHidden(recentClear,surpriseOpen||!recentOnly||(!recentKeys.length&&recentStorageState==='local'));
        searchHidden(recentNote,surpriseOpen||!recentOnly||!recentNotice);searchText(recentNote,recentNotice);
    }
    function rosterCatalog(keys){
        // Prefer the actual search catalog, with a safe roster-based fallback if
        // a confirmed room's banner is temporarily missing from this MOTD.
        var known=new Map(channels.map(function(item){return [favoriteRoomKey(item.room),item];}));
        return keys.map(function(key){
            if(known.has(key))return known.get(key);
            var room=recentRoster.get(key),name=room.replace(/[-_]/g,' '),tags=channelTags(name,room,null,null);
            return {room:room,name:name,tags:tags,url:'/r/'+encodeURIComponent(room),search:normalize(name+' '+room+' '+tags.join(' '))};
        });
    }

    function recentCatalog(){return rosterCatalog(recentKeys);}
    // V238: a random discovery preview. Never navigate until the visitor
    // explicitly clicks Visit channel. All filtering and sampling are local.
    var surpriseOpen=false,surpriseKey=null,surpriseFilterKey=null,surpriseSeen=new Set(),surpriseEligibleCount=0,surpriseCanVisit=false;
    var surpriseButton=null,surprisePanel=null,surpriseName=null,surpriseCount=null,surprisePlaying=null,surpriseTags=null,surpriseChoice=null,surpriseNote=null,surpriseVisit=null,surpriseAgain=null;
    function surpriseCandidates(query){
        var words=query.split(' ').filter(Boolean),current=currentRecentRoom();
        return rosterCatalog(Array.from(recentRoster.keys())).filter(function(item){
            if(favoriteRoomKey(item.room)===current)return false;
            if(watchlistOnly&&!watchlistMatches(item.room.toLowerCase()).length)return false;
            if(!matchesSearchWords(item,words)||!genreMatches(item))return false;
            var count=liveCount(item);
            return activityFilter==='active'?count!==null&&count>0:activityFilter==='inactive'?count===0:true;
        });
    }
    function surpriseChoiceFrom(pool){
        if(!pool.length)return null;
        // Never repeat the currently selected room when another match exists.
        var options=pool.filter(function(item){return favoriteRoomKey(item.room)!==surpriseKey;});
        if(!options.length)options=pool;
        // Prefer channels outside recent browsing history, but don't dead-end
        // if every qualifying channel has already been visited.
        var undiscovered=options.filter(function(item){return !recentKeys.includes(favoriteRoomKey(item.room));});
        if(undiscovered.length)options=undiscovered;
        var unseen=options.filter(function(item){return !surpriseSeen.has(favoriteRoomKey(item.room));});
        if(unseen.length)options=unseen;
        var item=options[Math.floor(Math.random()*options.length)];
        surpriseKey=favoriteRoomKey(item.room);surpriseSeen.add(surpriseKey);
        return item;
    }
    function openSurprise(){
        if(surpriseOpen)return;
        readRecent();
        surpriseOpen=true;surpriseKey=null;surpriseFilterKey=null;surpriseSeen.clear();
        renderResults();
    }
    function closeSurprise(redraw){
        if(!surpriseOpen)return;
        surpriseOpen=false;surpriseKey=null;surpriseFilterKey=null;surpriseSeen.clear();surpriseCanVisit=false;surpriseEligibleCount=0;
        if(surprisePanel&&surprisePanel.parentNode)surprisePanel.remove();
        if(redraw)renderResults();
    }
    function rerollSurprise(){
        if(!surpriseOpen)return;
        readRecent();
        var pool=surpriseCandidates(searchQuery(input.value));
        if(pool.length)surpriseChoiceFrom(pool);
        renderResults();
    }
    function updateSurpriseButton(){
        if(!surpriseButton)return;
        searchAttr(surpriseButton,'aria-pressed',String(surpriseOpen));
        searchAttr(surpriseButton,'aria-expanded',String(surpriseOpen));
        searchAttr(surpriseButton,'title',surpriseOpen?'Close this discovery preview.':'Preview a random DBN channel using your search and filters.');
    }
    function makeSurprisePanel(){
        if(surprisePanel)return;
        surprisePanel=makeSearchNode('section','dbn238-surprise-panel','');
        surprisePanel.id=ROOT_ID+'-surprise';
        surprisePanel.setAttribute('aria-label','Random DBN channel preview');
        var top=makeSearchNode('div','dbn238-surprise-top','',surprisePanel);
        makeSearchNode('span','dbn238-surprise-heading','YOUR RANDOM CHANNEL',top);
        surpriseChoice=makeSearchNode('div','dbn238-surprise-choice','',surprisePanel);
        var info=makeSearchNode('div','dbn238-surprise-info','',surpriseChoice);
        var headline=makeSearchNode('div','dbn238-surprise-headline','',info);
        surpriseName=makeSearchNode('span','dbn238-surprise-name','',headline);
        surpriseName.setAttribute('aria-live','polite');
        surpriseCount=makeSearchNode('span','dbn233-search-count dbn238-surprise-viewers','',headline);
        surprisePlaying=makeNowPlayingRow(info,true);
        surpriseTags=makeSearchNode('div','dbn238-surprise-tags','',info);
        var actions=makeSearchNode('div','dbn238-surprise-actions','',surprisePanel);
        surpriseVisit=makeSearchNode('a','dbn238-surprise-visit','Visit channel',actions);
        surpriseVisit.hidden=true;
        surpriseVisit.addEventListener('click',function(event){
            var key=surpriseKey;
            if(!surpriseOpen||!surpriseCanVisit||!key||!surpriseCandidates(searchQuery(input.value)).some(function(item){return favoriteRoomKey(item.room)===key;})){
                if(event.preventDefault)event.preventDefault();
                renderResults();
            }
        });
        surpriseAgain=makeSearchNode('button','dbn238-surprise-again','Try another',actions);surpriseAgain.type='button';
        surpriseAgain.addEventListener('click',rerollSurprise);
        surpriseNote=makeSearchNode('div','dbn238-surprise-note','',surprisePanel);
        surpriseNote.setAttribute('role','status');
    }
    function renderSurprise(query){
        if(cards.size||emptyNode)removeSearchCards();
        makeSurprisePanel();
        if(surprisePanel.parentNode!==results)results.appendChild(surprisePanel);
        var filterKey=JSON.stringify([query,genreFilter,activityFilter,searchMode,recentlyStartedOnly,watchlistOnly]);
        if(filterKey!==surpriseFilterKey){
            surpriseFilterKey=filterKey;surpriseKey=null;surpriseSeen.clear();
        }
        var pool=surpriseCandidates(query);
        surpriseEligibleCount=pool.length;
        if(!surpriseKey&&pool.length)surpriseChoiceFrom(pool);
        // A directory refresh must not swap the destination behind the viewer's
        // back. Keep the preview and disable Visit if it no longer qualifies.
        var item=surpriseKey?rosterCatalog([surpriseKey])[0]:null;
        var eligible=!!item&&pool.some(function(choice){return favoriteRoomKey(choice.room)===surpriseKey;});
        surpriseCanVisit=eligible;
        searchText(status,pool.length+(pool.length===1?' eligible DBN channel':' eligible DBN channels')+' · random discovery'+(watchlistOnly?' · watchlist':'')+(recentlyStartedOnly?' · recent title changes':''));
        lastMatches=pool.length;lastVisible=eligible?1:0;
        searchHidden(moreButton,true);
        searchHidden(surpriseChoice,!item);
        if(item){
            var count=liveCount(item),state=count===null?'unknown':count===0?'inactive':'active';
            searchText(surpriseName,item.name);
            searchText(surpriseCount,count===null?'Unknown':count===0?'0 reported':numberFormat.format(count)+(count===1?' viewer':' viewers'));
            searchAttr(surpriseCount,'data-state',state);
            searchAttr(surpriseCount,'title',state==='unknown'?'No confirmed fresh viewer count.':state==='inactive'?'No viewers reported in two recent public directory checks; not a guaranteed live zero.':'Viewers reported in the latest public directory check.');
            renderNowPlaying(surprisePlaying,item);
            searchText(surpriseTags,item.tags.slice(0,5).join(' · '));searchHidden(surpriseTags,!item.tags.length);
        }
        var visitWasFocused=document.activeElement===surpriseVisit;
        if(eligible){
            // The link is generated from the confirmed roster, not arbitrary
            // banner URLs or storage-provided strings.
            searchAttr(surpriseVisit,'href','/r/'+encodeURIComponent(recentRoster.get(surpriseKey)));
            searchAttr(surpriseVisit,'aria-label','Visit '+item.name);
        }else if(surpriseVisit.getAttribute('href')!==null){
            surpriseVisit.removeAttribute('href');
        }
        searchHidden(surpriseVisit,!eligible);
        var canReroll=pool.some(function(choice){return favoriteRoomKey(choice.room)!==surpriseKey;});
        if(surpriseAgain.disabled!==!canReroll)surpriseAgain.disabled=!canReroll;
        if(!eligible&&visitWasFocused)searchFocus(canReroll?surpriseAgain:surpriseButton);
        searchAttr(surpriseAgain,'title',canReroll?'Preview a different eligible channel.':'No other eligible channel right now.');
        var note;
        if(!item){
            note=watchlistOnly&&!watchlistTerms.size?'Add a saved title phrase in Watchlist first.':watchlistOnly&&!watchlistReady()?'Waiting for fresh reported program titles.':watchlistOnly&&!pool.length?'No watchlist channels match your search and filters.':searchMode==='programs'&&programUnavailable()?'Waiting for fresh program titles. Switch to Channels to browse by name or genre.':
                activityFilter!=='all'&&audienceState!=='fresh'?'Waiting for fresh viewer counts. Choose All channels in Activity or try again when counts refresh.':
                activityFilter==='inactive'&&!audienceConfirmed?'Waiting for a second directory check to confirm inactive channels.':
                recentlyStartedOnly?recentProgramEmpty():
                'No other DBN channels match your search and filters. Try changing them.';
        }else if(!eligible){
            note=activityFilter!=='all'&&audienceState!=='fresh'?'Viewer counts are unavailable. The previous choice remains visible; wait for fresh counts or choose All channels.':
                'This channel no longer matches the active filters. Try another or change your filters.';
        }else if(pool.length===1)note='Only one other channel matches your current search and filters.';
        else note=recentKeys.includes(surpriseKey)?'This channel is in your recent history. Try another or choose Visit channel.':'Choose Visit channel to switch rooms, or Try another to keep exploring.';
        searchText(surpriseNote,note);
    }

    function genreMatches(item){
        if(genreFilter==='all')return true;
        var genre=genres.find(function(g){return g.id===genreFilter;});
        if(!genre)return true;
        return item.tags.some(function(tag){
            var padded=' '+normalize(tag)+' ';
            return genre.terms.some(function(term){return padded.indexOf(' '+normalize(term)+' ')>=0;});
        });
    }
    function liveCount(item){
        var count=audienceMap.get(item.room.toLowerCase());
        return audienceState==='fresh'&&Number.isSafeInteger(count)&&count>=0?count:null;
    }
    function alpha(a,b){return a.name.localeCompare(b.name)||a.room.localeCompare(b.room);}
    function priority(item,query){
        if(!query)return 0;
        if(searchMode==='programs'){
            var title=programIndex.get(item.room.toLowerCase())||'';
            return title===query?4:title.startsWith(query)?3:title.indexOf(query)>=0?2:1;
        }
        var name=normalize(item.name),room=normalize(item.room);
        if(name===query||room===query)return 4;
        if(name.startsWith(query)||room.startsWith(query))return 3;
        if(name.indexOf(query)>=0||room.indexOf(query)>=0)return 2;
        return 1;
    }
    function compareSearch(a,b,query){
        if(sortMode==='alpha')return alpha(a,b);
        if(sortMode==='most'||sortMode==='fewest'){
            var ac=liveCount(a),bc=liveCount(b);
            // Unknown is never treated as zero. Keep unknowns last in either count sort.
            if(ac===null&&bc!==null)return 1;
            if(bc===null&&ac!==null)return -1;
            if(ac!==null&&bc!==null&&ac!==bc)return sortMode==='most'?bc-ac:ac-bc;
            return alpha(a,b);
        }
        if(searchMode==='programs'&&recentlyStartedOnly){
            var now=programClock(),changed=(recentProgramChange(b.room.toLowerCase(),now)||0)-(recentProgramChange(a.room.toLowerCase(),now)||0);
            return changed||priority(b,query)-priority(a,query)||alpha(a,b);
        }
        if(recentOnly)return recentKeys.indexOf(favoriteRoomKey(a.room))-recentKeys.indexOf(favoriteRoomKey(b.room));
        return priority(b,query)-priority(a,query)||alpha(a,b);
    }
    function searchMatches(query){
        var words=query.split(' ').filter(Boolean);
        return (recentOnly?recentCatalog():searchMode==='programs'?rosterCatalog(Array.from(recentRoster.keys())):favoritesOnly?favoriteCatalog():channels).filter(function(item){
            if(favoritesOnly&&!favoriteKeys.has(favoriteRoomKey(item.room)))return false;
            if(watchlistOnly&&!watchlistMatches(item.room.toLowerCase()).length)return false;
            if(!matchesSearchWords(item,words)||!genreMatches(item))return false;
            var count=liveCount(item);
            return activityFilter==='active'?count!==null&&count>0:activityFilter==='inactive'?count===0:true;
        }).sort(function(a,b){return compareSearch(a,b,query);});
    }
    function searchOpen(query){
        return !!(searchMode==='programs'||surpriseOpen||favoritesOnly||recentOnly||watchlistOnly||query||browseOpen||activityFilter!=='all'||genreFilter!=='all'||sortMode!=='match');
    }
    function updateLiveStatus(){
        if(audienceState==='fresh'&&audienceAt!==null){
            searchText(liveStatus,'Directory counts · '+new Date(audienceAt).toLocaleTimeString([],{hour:'numeric',minute:'2-digit',hour12:true}));
            searchAttr(liveStatus,'data-state','fresh');
        }else{
            searchText(liveStatus,audienceState==='unavailable'?'Viewer counts unavailable':'Viewer counts pending');
            searchAttr(liveStatus,'data-state','unknown');
        }
    }
    function cleanDirectoryTitle(value){
        if(typeof value!=='string')return null;
        var title=value.replace(/\s+/g,' ').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,'').trim();
        if(!title||/^(?:[-–—]+|n\/a|not available|none|nothing playing|no media|unknown)$/i.test(title))return null;
        if(title.length>4096)return null;
        return title;
    }
    function makeNowPlayingRow(parent,wide){
        var row=makeSearchNode('div','dbn239-now-playing'+(wide?' dbn239-playing-wide':''),'',parent);
        var label=makeSearchNode('span','dbn239-playing-label','Now playing',row);
        return {row:row,label:label,value:makeSearchNode('span','dbn239-playing-text','',row)};
    }
    function renderNowPlaying(field,item){
        var title=audienceState==='fresh'?playingMap.get(item.room.toLowerCase()):null;
        var fallback=audienceState==='pending'?'Waiting for directory':'Program information unavailable';
        var now=programClock(),changed=title?recentProgramChange(item.room.toLowerCase(),now):null;
        var watch=watchlistMatches(item.room.toLowerCase());
        var programLabel=changed!==null?programChangeLabel(changed,now):'Now playing';
        searchText(field.label,watch.length?'Watchlist · '+programLabel:programLabel);
        searchAttr(field.row,'data-watchlist-match',String(watch.length>0));
        searchAttr(field.row,'data-changed',String(changed!==null));
        var local=programChanges.get(item.room.toLowerCase());
        var fromShared=changed!==null&&(sharedRecentProgramChange(item.room.toLowerCase(),now)===changed||local&&local.at===changed&&local.source==='shared');
        searchAttr(field.row,'data-change-source',changed===null?'none':fromShared?'shared':'local');
        searchAttr(field.label,'title',(changed!==null?'A different title was detected in the '+(fromShared?'shared':'local')+' public directory at '+new Date(changed).toLocaleTimeString([],{hour:'numeric',minute:'2-digit',hour12:true})+'. Actual playback start is not verified.':'Latest reported title; actual playback start is not verified.')+(watch.length?' Watchlist match: '+watch.slice(0,3).join(', ')+'.':''));
        searchText(field.value,title||fallback);
        searchAttr(field.row,'data-state',title?'reported':'unknown');
        searchAttr(field.value,'title',title?title+' — reported by public directory at '+new Date(playingAt).toLocaleTimeString([],{hour:'numeric',minute:'2-digit',hour12:true})+'; may lag playback.':'No fresh title reported by the public directory.');
    }
    function cardFor(item){
        var key=item.room.toLowerCase(),card=cards.get(key);
        if(!card){
            // Favorite buttons are siblings of the channel link, never nested
            // interactive controls. They cannot accidentally navigate to the room.
            var root=makeSearchNode('div','dbn235-result-card','');
            var link=makeSearchNode('a','dbn-search-result','',root);
            var head=makeSearchNode('div','dbn233-result-head','',link);
            card={root:root,link:link,name:makeSearchNode('span','dbn-search-result-name','',head),
                count:makeSearchNode('span','dbn233-search-count','',head),
                room:makeSearchNode('span','dbn-search-result-room','',link),
                playing:makeNowPlayingRow(link,false),
                tags:makeSearchNode('span','dbn-search-result-tags','',link),
                star:makeSearchNode('button','dbn235-favorite-star','☆',root)};
            card.star.type='button';
            card.star.addEventListener('click',function(event){
                if(event.preventDefault)event.preventDefault();
                if(event.stopPropagation)event.stopPropagation();
                toggleFavorite(key);
            });
            cards.set(key,card);
        }
        searchAttr(card.link,'href',item.url);
        searchText(card.name,item.name);searchText(card.room,'/r/'+item.room+(recentOnly&&key===currentRecentRoom()?' · Current channel':''));
        renderNowPlaying(card.playing,item);
        searchText(card.tags,item.tags.length?'Tags: '+item.tags.slice(0,7).join(' · '):'');searchHidden(card.tags,!item.tags.length);
        var count=liveCount(item);
        var state=count===null?'unknown':count>0?'active':'inactive';
        var label=count===null?'Unknown':count===0?'0 reported':numberFormat.format(count)+(count===1?' viewer':' viewers');
        searchAttr(card.count,'data-state',state);searchText(card.count,label);
        var newly=state==='active'&&favoriteKeys.has(key)&&newlyActiveFavorites.has(key);
        searchAttr(card.count,'data-new-active',String(newly));
        searchAttr(card.count,'title',state==='active'?'Viewers reported in the latest public directory check.'+(newly?' A saved favorite became active in the last 5 minutes.':''):state==='inactive'?'No viewers reported in two recent public directory checks; not a guaranteed live zero.':'No confirmed fresh viewer count for this channel.');
        updateFavoriteStar(card,item);
        return card;
    }
    function searchFocus(node){
        if(node&&typeof node.focus==='function')try{node.focus({preventScroll:true});}catch(_){}
    }
    function removeSearchCards(){
        cards.forEach(function(card){card.root.remove();});cards.clear();
        if(emptyNode){emptyNode.remove();emptyNode=null;}
    }
    function showEmpty(text){
        var focused=document.activeElement,wasFocused=false;
        cards.forEach(function(card){if(card.root.contains(focused))wasFocused=true;card.root.remove();});cards.clear();
        if(!emptyNode)emptyNode=makeSearchNode('div','dbn-search-empty','',results);
        searchText(emptyNode,text);
        if(wasFocused)searchFocus(scopeFocus());
    }
    function reconcileSearchCards(items){
        if(emptyNode){emptyNode.remove();emptyNode=null;}
        var desired=new Set(items.map(function(item){return item.room.toLowerCase();}));
        var focused=document.activeElement,focusedCard=null,focusedIndex=-1,focusedStar=false;
        cards.forEach(function(card,key){
            if(card.root.contains(focused)){
                focusedCard=card;focusedStar=focused===card.star;
                focusedIndex=Array.prototype.indexOf.call(results.children,card.root);
            }
            if(!desired.has(key)){card.root.remove();cards.delete(key);}
        });
        items.forEach(function(item,i){
            var card=cardFor(item),before=results.children[i]||null;
            if(before!==card.root)results.insertBefore(card.root,before);
        });
        if(focusedCard){
            if(focusedCard.root.parentNode===results){
                if(document.activeElement!==focused)searchFocus(focused);
            }else if(items.length){
                var neighbor=cards.get(items[Math.max(0,Math.min(items.length-1,focusedIndex))].room.toLowerCase());
                searchFocus(focusedStar?neighbor.star:neighbor.link);
            }else searchFocus(scopeFocus());
        }
    }
    function renderResults(){
        if(!input||!results||!counter||!status)return;
        mergeSharedProgramEvidence(programClock());
        refreshWatchlistIndex();
        var query=searchQuery(input.value),open=searchOpen(query);
        var clear=document.getElementById(ROOT_ID+'-clear');
        if(clear&&clear.style.display!==(input.value?'inline-block':'none'))clear.style.display=input.value?'inline-block':'none';
        updateSearchMode();
        searchText(browseButton,surpriseOpen?'Back to search':favoritesOnly||recentOnly||watchlistOnly?'All channels':open?'Close results':'Browse all');searchAttr(browseButton,'aria-expanded',String(open&&!surpriseOpen&&!favoritesOnly&&!recentOnly&&!watchlistOnly));
        updateFavoritesView();updateWatchlistView();updateRecentView();updateSurpriseButton();
        if(sortSelect.disabled!==surpriseOpen)sortSelect.disabled=surpriseOpen;
        updateLiveStatus();
        searchRoot.querySelectorAll('.dbn-search-genre').forEach(function(button){
            searchAttr(button,'aria-pressed',String(button.getAttribute('data-genre')===genreFilter));
        });
        searchHidden(results,!open);
        if(surpriseOpen){renderSurprise(query);return;}
        if(!open){
            lastMatches=0;lastVisible=0;
            if(cards.size||emptyNode)removeSearchCards();
            searchText(status,'Start typing or browse channels.');
            searchHidden(moreButton,true);
            return;
        }
        var matches=searchMatches(query),visible=matches.slice(0,resultLimit);
        lastMatches=matches.length;lastVisible=visible.length;
        var availability=favoriteAvailability();
        searchText(status,matches.length+(watchlistOnly?(matches.length===1?' watchlist match':' watchlist matches'):recentOnly?(matches.length===1?' recently visited channel':' recently visited channels'):favoritesOnly?(activityFilter==='active'?(matches.length===1?' active favorite channel':' active favorite channels'):(matches.length===1?' favorite channel':' favorite channels')):(matches.length===1?' matching channel':' matching channels'))+
            (searchMode==='programs'?' · program title matches':'')+
            (recentlyStartedOnly?' · title changes in last 5 min · '+(sharedProgramsFresh(programClock())?'Shared + local':'Local only'):'')+
            (matches.length>visible.length?' · showing '+visible.length+' of '+matches.length:'')+
            (favoritesOnly&&availability.missing?' · '+availability.missing+' saved outside this directory':'')+
            (recentOnly?(sortMode==='match'?(recentlyStartedOnly?' · newest title changes first':' · newest first'):'')+(recentStorageState==='session'?' · page only':recentStorageState==='invalid'?' · history unavailable':' · saved in this browser'):''));
        if(!matches.length){
            var message=watchlistOnly&&!watchlistTerms.size?'Save a show, movie or title phrase above to find matching programs across DBN.':watchlistOnly&&!watchlistReady()?'Your saved phrases are ready. Waiting for fresh reported program titles.':recentOnly&&!recentKeys.length?'No recent channels yet. Visit any DBN channel to start your history.':
                favoritesOnly&&!availability.total?'No favorites yet. Browse channels, then click the ☆ beside a result to save it.':
                favoritesOnly&&!availability.listed?'Your saved favorites are not currently present in this channel directory.':
                searchMode==='programs'&&programUnavailable()?'No fresh program titles are available. Wait for the directory to update or switch to Channels.':
                activityFilter!=='all'&&audienceState!=='fresh'?'Viewer counts are not available yet. Choose All channels in Activity to browse.':
                activityFilter==='inactive'&&!audienceConfirmed?'Waiting for a second directory check to confirm inactive channels.':
                recentlyStartedOnly?recentProgramEmpty():
                favoritesOnly&&activityFilter==='active'&&!query&&genreFilter==='all'?'No saved channels are currently reported active.'+(favoriteActivitySummary().unknown?' Some viewer counts are not confirmed yet.':'')+' Turn off Active only to see all favorites.':
                watchlistOnly?'No reported program titles match your watchlist and filters. Try another phrase or clear the filters.':
                searchMode==='programs'?'No reported program titles match this search and filters. Try another title or switch to Channels.':
                recentOnly?'No recent channels match these filters. Clear the search or change filters.':favoritesOnly?'No favorites match these filters. Clear the search or change filters.':'No DBN channels match these filters.';
            showEmpty(message);
        }else reconcileSearchCards(visible);
        var remaining=matches.length-visible.length;
        searchHidden(moreButton,remaining<=0);
        if(remaining>0)searchText(moreButton,'Show '+Math.min(MAX_RESULTS,remaining)+' more channels');
    }
    // Current public directory titles are optional and independent of viewer-count validation.
    // Never carry a title forward from an old, missing, or unavailable snapshot.
    function decodeSearchTitles(packet){
        var empty={at:null,map:new Map()};
        if(packet.state!=='fresh'||!Number.isSafeInteger(packet.titlesAt)||packet.titlesAt<0||
           packet.titlesAt>packet.at||packet.at-packet.titlesAt>60000||
           !Array.isArray(packet.titles)||packet.titles.length>97)return empty;
        var map=new Map();
        for(var i=0;i<packet.titles.length;i++){
            var pair=packet.titles[i];
            if(!Array.isArray(pair)||pair.length!==2||!recentRoster.has(pair[0])||
               typeof pair[1]!=='string'||pair[1].length>4096||map.has(pair[0]))return empty;
            var title=cleanDirectoryTitle(pair[1]);
            if(!title)return empty;
            map.set(pair[0],title);
        }
        return map.size?{at:packet.titlesAt,map:map}:empty;
    }
    // Accept counts and optional current titles from the dashboard already running locally.
    // No storage scans, polling, new endpoints, or room joins.
    function receiveSearchAudience(packet){
        if(!packet||!Array.isArray(packet.entries)||packet.entries.length>97||
           !['fresh','pending','unavailable'].includes(packet.state))return;
        var next=new Map();
        if(packet.state==='fresh'){
            if(!Number.isSafeInteger(packet.at)||packet.at<0)return;
            for(var i=0;i<packet.entries.length;i++){
                var entry=packet.entries[i];
                if(!Array.isArray(entry)||entry.length!==2||typeof entry[0]!=='string'||!/^[a-z0-9_-]+$/.test(entry[0])||
                    !Number.isSafeInteger(entry[1])||entry[1]<0||next.has(entry[0]))return;
                if(entry[1]===0&&!packet.confirmed)return;
                next.set(entry[0],entry[1]);
            }
        }
        var program=decodeSearchTitles(packet);
        var signature=packet.state+'|'+(packet.state==='fresh'?packet.at:null)+'|'+!!packet.confirmed+'|'+JSON.stringify(Array.from(next.entries()))+'|'+program.at+'|'+JSON.stringify(Array.from(program.map.entries()));
        if(signature===audienceSignature)return;
        trackProgramChanges(program);
        trackFavoriteActivity(packet,next);
        audienceSignature=signature;audienceMap=next;audienceState=packet.state;audienceAt=packet.state==='fresh'?packet.at:null;
        audienceConfirmed=packet.state==='fresh'&&packet.confirmed===true;
        playingMap=program.map;playingAt=program.at;
        programIndex=new Map();
        playingMap.forEach(function(title,key){programIndex.set(key,normalizeProgram(title));});
        renderResults();
    }
    // V272: a read-only snapshot for channel surfing; never expose mutable
    // favoriteKeys or require a second write/storage list.
    window.__DBNReadFavoritesForSurfV272=function(){
        return {ready:favoriteStorageRaw!==undefined||favoriteStorageState!=='local',state:favoriteStorageState,rooms:Array.from(favoriteKeys)};
    };
    window.__DBNLiveSearchAudienceV233=receiveSearchAudience;
    window.DBNLiveSearchCheck=function(){
        return {version:275,watchlistOnly:watchlistOnly,watchlistSaved:watchlistTerms.size,watchlistMatches:watchlistReady()?(refreshWatchlistIndex(),watchlistMatchMap.size):null,watchlistStorage:watchlistStorageState,watchlistReady:watchlistReady(),sharedProgramAt:sharedProgramAt,sharedProgramFresh:sharedProgramsFresh(programClock()),sharedProgramCompared:sharedProgramCompared,sharedProgramChanges:sharedProgramCount(programClock()),recentlyStartedOnly:recentlyStartedOnly,recentProgramChanges:recentProgramCount(programClock()),programCompared:programCompared,programChangeWindowMinutes:PROGRAM_CHANGE_WINDOW/60000,searchMode:searchMode,programSearchTitles:programIndex.size,favoriteActivity:favoriteActivitySummary(),knownTitles:playingMap.size,titlesAt:playingAt,surpriseOpen:surpriseOpen,surpriseEligible:surpriseEligibleCount,surpriseSelected:surpriseKey,surpriseCanVisit:surpriseCanVisit,recentOnly:recentOnly,recentCount:recentKeys.length,recentStorage:recentStorageState,favoritesOnly:favoritesOnly,favoriteCount:favoriteKeys.size,favoriteStorage:favoriteStorageState,favoritesAvailable:favoriteAvailability().listed,channels:channels.length,query:input?input.value:'',genre:genreFilter,activity:activityFilter,sort:sortMode,
            matches:lastMatches,visible:lastVisible,countsState:audienceState,countsAt:audienceAt,knownCounts:audienceMap.size,confirmedInactive:audienceConfirmed};
    };
    function resetSearch(){
        closeSurprise(false);
        favoritesOnly=false;recentOnly=false;watchlistOnly=false;priorSearch=null;
        input.value='';searchMode='channels';recentlyStartedOnly=false;activityFilter='all';genreFilter='all';sortMode='match';browseOpen=false;resultLimit=MAX_RESULTS;
        applySearchSelects();renderResults();
    }
    function buildFilter(parent,label,cls,options,onChange){
        var wrap=makeSearchNode('label','dbn233-filter','',parent);
        makeSearchNode('span','dbn233-filter-label',label,wrap);
        var select=makeSearchNode('select',cls,'',wrap);select.setAttribute('aria-label',label);
        options.forEach(function(pair){var opt=makeSearchNode('option','',pair[1],select);opt.value=pair[0];});
        select.addEventListener('change',function(){
            onChange(select.value);browseOpen=true;resultLimit=MAX_RESULTS;renderResults();
        });
        return select;
    }
    function createSearch(){
        var motd=findMOTD();
        if(!motd)return false;
        addStyles();
        if(!searchRoot){
            var oldRoot=document.getElementById(ROOT_ID),priorInput=oldRoot&&oldRoot.querySelector('.dbn-search-input'),priorQuery=priorInput?priorInput.value:'';
            // Only replace our own old search UI; never touch the MOTD HTML or banner tree.
            if(oldRoot)oldRoot.remove();
            searchRoot=makeSearchNode('section','','');
            searchRoot.id=ROOT_ID;searchRoot.setAttribute('aria-label','Search the DBN channel network');
            makeSearchNode('h2','dbn-search-title','🔎 Search the Doodoo Buttchump Network',searchRoot);
            counter=makeSearchNode('p','dbn-search-caption','Search DBN channels',searchRoot);counter.id=ROOT_ID+'-counter';
            var modes=makeSearchNode('div','dbn246-search-modes','',searchRoot);
            modes.setAttribute('role','group');modes.setAttribute('aria-label','Search mode');
            [['channels','Channels'],['programs','Now Playing']].forEach(function(pair){
                var button=makeSearchNode('button','dbn246-search-mode',pair[1],modes);button.type='button';
                button.setAttribute('data-mode',pair[0]);button.setAttribute('aria-controls',ROOT_ID+'-results');
                searchModeButtons.push({mode:pair[0],button:button});
                button.addEventListener('click',function(){setSearchMode(pair[0]);});
            });
            var field=makeSearchNode('div','dbn-search-field','',searchRoot);
            makeSearchNode('span','dbn-search-symbol','⌕',field).setAttribute('aria-hidden','true');
            input=makeSearchNode('input','dbn-search-input','',field);input.id=ROOT_ID+'-input';
            input.type='search';input.autocomplete='off';input.spellcheck=false;
            input.placeholder='Try horror, comedy, sports, Slasher TV...';input.setAttribute('aria-label','Search DBN channels by name or genre');
            input.value=priorQuery;
            var clear=makeSearchNode('button','dbn-search-clear','Clear',field);clear.id=ROOT_ID+'-clear';clear.type='button';
            var quick=makeSearchNode('div','dbn-search-genres','',searchRoot);quick.setAttribute('aria-label','Browse by genre');
            makeSearchNode('span','dbn-search-genres-label','Quick genres:',quick);
            quickGenres.forEach(function(pair){
                var button=makeSearchNode('button','dbn-search-genre',pair[0],quick);button.type='button';
                button.setAttribute('data-genre',pair[1]);button.setAttribute('aria-pressed','false');
                button.addEventListener('click',function(){
                    genreFilter=genreFilter===pair[1]?'all':pair[1];genreSelect.value=genreFilter;
                    browseOpen=true;resultLimit=MAX_RESULTS;renderResults();
                });
            });
            var filters=makeSearchNode('div','dbn233-filter-bar','',searchRoot);filters.setAttribute('aria-label','Filter and sort channels');
            genreSelect=buildFilter(filters,'Genre','dbn233-genre-select',genres.map(function(g){return [g.id,g.label];}),function(v){genreFilter=v;});
            activitySelect=buildFilter(filters,'Activity','dbn233-activity-select',[['all','All channels'],['active','Active'],['inactive','Inactive (0 reported)']],function(v){activityFilter=v;});
            sortSelect=buildFilter(filters,'Sort','dbn233-sort-select',[['match','Best match'],['alpha','A–Z'],['most','Most viewers'],['fewest','Fewest viewers']],function(v){sortMode=v;});
            genreSelect.value=genreFilter;activitySelect.value=activityFilter;sortSelect.value=sortMode;
            var viewControls=makeSearchNode('div','dbn235-view-controls','',filters);
            browseButton=makeSearchNode('button','dbn233-browse','Browse all',viewControls);browseButton.type='button';
            browseButton.setAttribute('aria-controls',ROOT_ID+'-results');
            browseButton.addEventListener('click',function(){
                if(surpriseOpen){closeSurprise(true);return;}
                if(favoritesOnly||recentOnly||watchlistOnly){leaveScope(true);return;}
                if(searchOpen(searchQuery(input.value)))resetSearch();else{browseOpen=true;resultLimit=MAX_RESULTS;renderResults();}
            });
            favoritesButton=makeSearchNode('button','dbn235-favorites','',viewControls);favoritesButton.type='button';
            makeSearchNode('span','dbn236-favorites-icon','★',favoritesButton).setAttribute('aria-hidden','true');
            var favoriteCopy=makeSearchNode('span','dbn244-favorites-copy','',favoritesButton);
            makeSearchNode('span','dbn236-favorites-label','Favorites',favoriteCopy);
            favoriteActivityBadge=makeSearchNode('span','dbn244-favorites-activity','— active',favoriteCopy);
            favoriteActivityBadge.setAttribute('aria-hidden','true');
            favoritesCountBadge=makeSearchNode('span','dbn236-favorites-count','0',favoritesButton);
            favoritesCountBadge.setAttribute('aria-hidden','true');
            favoritesButton.setAttribute('aria-controls',ROOT_ID+'-results');
            favoritesButton.addEventListener('click',function(){
                if(surpriseOpen){closeSurprise(false);if(favoritesOnly){renderResults();return;}}
                if(favoritesOnly)leaveFavorites(false);else enterFavorites();
            });
            makeWatchlistButton(viewControls);
            recentButton=makeSearchNode('button','dbn237-recent','',viewControls);recentButton.type='button';
            makeSearchNode('span','dbn237-recent-icon','◷',recentButton).setAttribute('aria-hidden','true');
            makeSearchNode('span','dbn237-recent-label','Recent',recentButton);
            recentCountBadge=makeSearchNode('span','dbn237-recent-count','0',recentButton);recentCountBadge.setAttribute('aria-hidden','true');
            recentButton.setAttribute('aria-controls',ROOT_ID+'-results');
            recentButton.addEventListener('click',function(){
                if(surpriseOpen){closeSurprise(false);if(recentOnly){renderResults();return;}}
                if(recentOnly)leaveScope(false);else enterScope('recent');
            });
            surpriseButton=makeSearchNode('button','dbn238-surprise','',viewControls);surpriseButton.type='button';
            makeSearchNode('span','dbn238-surprise-icon','⤨',surpriseButton).setAttribute('aria-hidden','true');
            makeSearchNode('span','dbn238-surprise-label','Surprise Me',surpriseButton);
            surpriseButton.setAttribute('aria-controls',ROOT_ID+'-results');
            surpriseButton.addEventListener('click',function(){if(surpriseOpen)closeSurprise(true);else openSurprise();});
            makeWatchlistPanel(searchRoot);
            var statusRow=makeSearchNode('div','dbn233-status-row','',searchRoot);
            status=makeSearchNode('p','dbn-search-status','',statusRow);status.id=ROOT_ID+'-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
            liveStatus=makeSearchNode('span','dbn233-live-status','',statusRow);
            recentProgramFilter=makeSearchNode('button','dbn247-recent-programs','Recently Started (5m)',statusRow);
            recentProgramFilter.type='button';recentProgramFilter.hidden=true;
            recentProgramFilter.setAttribute('aria-controls',ROOT_ID+'-results');
            recentProgramFilter.setAttribute('aria-label','Show program title changes detected within the last 5 minutes');
            recentProgramFilter.setAttribute('title','Shows title changes detected by shared directory history and this page within five minutes, not verified playback start times. Uses existing directory checks.');
            recentProgramFilter.addEventListener('click',function(){
                if(searchMode!=='programs')return;
                recentlyStartedOnly=!recentlyStartedOnly;resultLimit=MAX_RESULTS;renderResults();
            });
            favoriteActiveFilter=makeSearchNode('button','dbn244-active-filter','Active only',statusRow);
            favoriteActiveFilter.type='button';favoriteActiveFilter.hidden=true;
            favoriteActiveFilter.setAttribute('aria-controls',ROOT_ID+'-results');
            favoriteActiveFilter.setAttribute('aria-label','Show only favorites with reported viewers');
            favoriteActiveFilter.addEventListener('click',function(){
                if(!favoritesOnly||surpriseOpen)return;
                activityFilter=activityFilter==='active'?'all':'active';
                activitySelect.value=activityFilter;resultLimit=MAX_RESULTS;renderResults();
            });
            recentClear=makeSearchNode('button','dbn237-clear-recent','Clear history',statusRow);recentClear.type='button';recentClear.hidden=true;
            recentClear.setAttribute('aria-label','Clear your recently visited DBN channel history');
            recentClear.addEventListener('click',clearRecentHistory);
            recentNote=makeSearchNode('div','dbn237-recent-note','',searchRoot);recentNote.hidden=true;recentNote.setAttribute('role','status');
            favoritesNote=makeSearchNode('div','dbn235-favorite-note','',searchRoot);
            favoritesNote.setAttribute('role','status');favoritesNote.hidden=true;
            results=makeSearchNode('div','dbn-search-results','',searchRoot);results.id=ROOT_ID+'-results';results.hidden=true;
            moreButton=makeSearchNode('button','dbn233-more','',searchRoot);moreButton.type='button';moreButton.hidden=true;
            moreButton.addEventListener('click',function(){
                var prior=resultLimit;resultLimit+=MAX_RESULTS;renderResults();
                if(moreButton.hidden&&results.children[prior])searchFocus(results.children[prior].querySelector('a.dbn-search-result'));
            });
            input.addEventListener('input',function(){resultLimit=MAX_RESULTS;renderResults();});
            input.addEventListener('keydown',function(event){
                if(event.key==='Enter'){
                    if(surpriseOpen){event.preventDefault();if(surpriseCanVisit)searchFocus(surpriseVisit);return;}
                    var first=results.querySelector('a.dbn-search-result');
                    if(first){event.preventDefault();first.click();}
                }
                if(event.key==='Escape'){if(surpriseOpen){closeSurprise(true);searchFocus(surpriseButton);}else resetSearch();}
            });
            clear.addEventListener('click',function(){input.value='';resultLimit=MAX_RESULTS;renderResults();input.focus();});
        }
        if(searchRoot.parentElement!==motd||motd.firstElementChild!==searchRoot)motd.insertBefore(searchRoot,motd.firstChild);
        return true;
    }

    function refresh() {
        if (!createSearch()) return;
        var next = collectChannels();
        // Preserve the typed query. Re-render only if the channel list changed.
        var oldSignature = channels.map(function (ch) { return ch.room + ':' + ch.name + ':' + ch.tags.join(','); }).join('|');
        var newSignature = next.map(function (ch) { return ch.room + ':' + ch.name + ':' + ch.tags.join(','); }).join('|');
        if (oldSignature !== newSignature) {
            channels = next;
            renderResults();
        } else if (status && !status.textContent) {
            // Also initialize a newly recreated MOTD search panel.
            renderResults();
        }
    }

    function queueRefresh() {
        if (refreshTimer !== null) return;
        refreshTimer = setTimeout(function () {
            refreshTimer = null;
            refresh();
        }, 300);
    }

    function initialize() {
        readFavorites();readWatchlist();rememberRecentVisit();refresh();
        if(typeof window.addEventListener==='function'){
            window.addEventListener('storage',function(event){
                if(event.key===FAVORITES_KEY||event.key===null)syncFavoriteViews();
                if(event.key===WATCHLIST_KEY||event.key===null)syncWatchlistViews();
                if(event.key===RECENT_KEY||event.key===null)syncRecentViews();
            });
            // A BFCache restoration is a real navigation; an ordinary pageshow
            // or returning to an already open tab is not a new visit.
            window.addEventListener('pageshow',function(event){
                syncFavoriteViews();syncWatchlistViews();
                if(event&&event.persisted){if(rememberRecentVisit())renderResults();}
                else syncRecentViews();
            });
        }
        document.addEventListener('visibilitychange',function(){if(!document.hidden){syncFavoriteViews();syncRecentViews();syncWatchlistViews();if(programChanges.size||sharedProgramMarks.size||recentlyStartedOnly||watchlistTerms.size)renderResults();}});
        var observer = new MutationObserver(function (records) {
            var root = document.getElementById(ROOT_ID);
            var relevant = records.some(function (record) {
                var target = record.target;
                if (root && (target === root || root.contains(target))) return false;
                if (record.type === 'attributes') return Boolean(target.closest && target.closest('.motd-banners'));
                if (target.nodeType === 1 && target.closest &&
                    target.closest('.motd-banners')) return true;
                return Array.from(record.addedNodes).some(function (node) {
                    return node.nodeType === 1 && (
                        (node.matches && node.matches('#motd, .motd-banners')) ||
                        (node.querySelector && node.querySelector('#motd, .motd-banners'))
                    );
                });
            });
            if (relevant) queueRefresh();
        });
        observer.observe(document.body, {
            childList: true, subtree: true, attributes: true,
            attributeFilter: ['data-tags', 'data-genres', 'data-keywords', 'alt', 'title', 'href']
        });
        console.log('[DBN V275] Program watchlist, shared Recently Started title changes, live search, Favorites activity, Surprise Me and recent channels ready.');
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initialize, { once: true });
    } else {
        initialize();
    }
})();
} catch (error) { console.error("[DBN V201] network search startup failed:", error); }

/* ==========================================================
   DBN V53 — HIDE REDUNDANT NAVBAR SEARCH ITEM
   Keep the full 97-channel / 724-tag search inside the MOTD.
   Only acts when the MOTD network search is present.
   Does not remove links, alter menus, or affect CyTube's
   separate video/library search field.
========================================================== */
try {
(function () {
    'use strict';
    if (window.DBNHideNavbarSearchV53Loaded) return;
    window.DBNHideNavbarSearchV53Loaded = true;

    var MOTD_SEARCH_ID = 'dbn-network-search-v4';
    var NAVS = 'nav, .navbar, #navbar, [role="navigation"]';
    var HIDE_CLASS = 'dbn-hide-navbar-search-v53';
    var queued = false;

    function isSearchLabel(text) {
        var clean = String(text || '')
            .replace(/[\u{1F50D}\u{1F50E}\u{1F50D}\u2315\u2316\uFE0F]/gu, '')
            .replace(/\s+/g, ' ')
            .trim()
            .replace(/^[^a-z0-9]+|[^a-z0-9]+$/gi, '')
            .toLowerCase();
        return /^(search|search dbn tv|dbn search|search channels|search dbn channels|search the doodoo buttchump network)$/.test(clean);
    }

    function isNavbarSearch(node) {
        if (!node || !node.closest || !node.closest(NAVS)) return false;
        if (node.closest('#' + MOTD_SEARCH_ID)) return false;
        // Do not hide arbitrary navigation links that contain the word search.
        return isSearchLabel(node.textContent) ||
            isSearchLabel(node.getAttribute('aria-label')) ||
            isSearchLabel(node.getAttribute('title'));
    }

    function hide(control) {
        if (!isNavbarSearch(control)) return;
        var item = control.closest('li');
        var nav = control.closest(NAVS);
        var target = control;
        // Hide the whole list item only when it contains this one action.
        // Preserve a parent that also contains dropdown menu choices.
        if (item && nav && nav.contains(item) &&
            item.querySelectorAll('a, button').length === 1 &&
            isSearchLabel(item.textContent)) {
            target = item;
        }
        if (target.classList.contains(HIDE_CLASS)) return;
        target.classList.add(HIDE_CLASS);
        target.style.setProperty('display', 'none', 'important');
        target.setAttribute('aria-hidden', 'true');
        // We never remove the element, so prior event handlers remain intact.
    }

    function scan() {
        if (!document.getElementById(MOTD_SEARCH_ID)) return;
        document.querySelectorAll(NAVS).forEach(function (nav) {
            // CyTube navigation may use ordinary links, buttons, or direct list items.
            nav.querySelectorAll('a, button, li').forEach(hide);
        });
    }

    function schedule() {
        if (queued) return;
        queued = true;
        setTimeout(function () {
            queued = false;
            scan();
        }, 80);
    }

    function init() {
        scan();
        var observer = new MutationObserver(function (mutations) {
            var relevant = mutations.some(function (mutation) {
                var t = mutation.target;
                if (t.nodeType === 1 && t.closest && t.closest(NAVS)) return true;
                return Array.from(mutation.addedNodes).some(function (node) {
                    return node.nodeType === 1 && (
                        (node.matches && node.matches(NAVS)) ||
                        (node.querySelector && node.querySelector(NAVS)) ||
                        (node.matches && node.matches('#' + MOTD_SEARCH_ID)) ||
                        (node.querySelector && node.querySelector('#' + MOTD_SEARCH_ID))
                    );
                });
            });
            if (relevant) schedule();
        });
        observer.observe(document.body, {childList: true, subtree: true});
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init, {once: true});
    } else {
        init();
    }
})();
} catch (error) { console.error("[DBN V201] navbar search startup failed:", error); }































/* =========================================
   DBN - PREVENT AUTO-SCROLL ON PAGE LOAD
   ========================================= */
try {
(function () {
  if (window.__dbnScrollFix || location.hash) return;
  window.__dbnScrollFix = true;

  if ("scrollRestoration" in history) {
    history.scrollRestoration = "manual";
  }

  let userInteracted = false;

  ["wheel", "touchstart", "pointerdown", "keydown"]
    .forEach(event => {
      window.addEventListener(event, () => {
        userInteracted = true;
      }, { once: true, passive: true });
    });

  function keepAtTop() {
    if (!userInteracted) {
      window.scrollTo({
        top: 0,
        left: 0,
        behavior: "instant"
      });
    }
  }

  keepAtTop();

  window.addEventListener("load", keepAtTop, {
    once: true
  });

  [200, 600, 1200].forEach(delay => {
    setTimeout(keepAtTop, delay);
  });
})();
} catch (error) { console.error("[DBN V201] scroll fix startup failed:", error); }





























/* DBN VISUAL UPGRADE V56 — CINEMATIC CYBERPUNK
   Append to the end of your existing shared JS.
   Remove this block to undo the visual changes.
*/
try {
(function () {
  'use strict';

  var STYLE_ID = 'dbn-visual-upgrade-v56';
  if (document.getElementById(STYLE_ID)) return;

  var css = `
/* Cinematic carousel frames */
.dbn-carousel-shell {
  background: linear-gradient(180deg,
    rgba(30,8,14,.98) 0%,
    rgba(4,5,10,.97) 45%,
    rgba(19,3,8,.98) 100%) !important;
  border: 1px solid rgba(255,73,87,.72) !important;
  border-radius: 11px !important;
  box-shadow:
    inset 0 1px 0 rgba(255,180,180,.16),
    inset 0 -8px 19px rgba(112,0,13,.20),
    0 8px 19px rgba(0,0,0,.64),
    0 0 12px rgba(224,13,36,.38) !important;
}

.dbn-carousel-shell::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  background: linear-gradient(90deg,
    rgba(255,34,55,.12),
    transparent 10%,
    transparent 90%,
    rgba(255,34,55,.12));
  z-index: 1;
}

/* Refined carousel navigation */
.dbn-carousel-shell .dbn-carousel-arrow {
  border: 1px solid rgba(255,165,165,.9) !important;
  border-radius: 6px !important;
  background: linear-gradient(180deg,
    #ce2637,#6b0610) !important;
  box-shadow:
    inset 0 1px 0 rgba(255,255,255,.22),
    0 0 10px rgba(255,36,57,.55) !important;
}

.dbn-carousel-shell .dbn-carousel-arrow:hover {
  background: linear-gradient(180deg,
    #ed3749,#8b0716) !important;
  box-shadow:
    0 0 16px rgba(255,40,64,.78) !important;
}

/* Banner hover illumination */
.dbn-carousel-shell .dbn-carousel-set
> .column > a[href] {
  border-radius: 4px;
  transition: box-shadow .2s ease;
}

.dbn-carousel-shell .dbn-carousel-set
> .column > a[href]:hover,
.dbn-carousel-shell .dbn-carousel-set
> .column > a[href]:focus-visible {
  box-shadow:
    0 0 0 1px rgba(255,105,110,.9),
    0 0 14px rgba(255,32,56,.45) !important;
}

/* Existing neon category artwork */
.movies-heading {
  filter:
    drop-shadow(0 0 7px rgba(255,35,51,.30));
}

/* Channel counters and decorative dividers */
.dbn-motd-section-count-v35 {
  position: relative !important;
  background: linear-gradient(180deg,
    rgba(36,5,11,.93),
    rgba(5,4,9,.97)) !important;
  border: 1px solid rgba(240,67,83,.72) !important;
  border-radius: 6px !important;
  box-shadow:
    0 0 8px rgba(228,22,42,.32),
    inset 0 1px 0 rgba(255,255,255,.08)
    !important;
}

.dbn-motd-section-count-v35::before,
.dbn-motd-section-count-v35::after {
  content: '';
  position: absolute;
  top: 50%;
  width: clamp(25px,10vw,110px);
  height: 1px;
  pointer-events: none;
  background: linear-gradient(90deg,
    transparent,#cf2237);
  box-shadow:
    0 0 7px rgba(245,35,55,.55);
}

.dbn-motd-section-count-v35::before {
  right: calc(100% + 12px);
}

.dbn-motd-section-count-v35::after {
  left: calc(100% + 12px);
  transform: rotate(180deg);
}

@media (max-width: 600px) {
  .dbn-motd-section-count-v35::before,
  .dbn-motd-section-count-v35::after {
    width: 25px;
  }
}
`;

  var style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = css;
  (document.head || document.documentElement)
    .appendChild(style);
})();
} catch (error) { console.error("[DBN V201] visual upgrade startup failed:", error); }




























/* DBN PHASE 2 — CINEMATIC BACKGROUND V57
   Append after V56. Remove this block to undo.
*/
try {
(function () {
  'use strict';

  var STYLE_ID = 'dbn-phase2-v57-style';
  var OVERLAY_CLASS = 'dbn-phase2-v57-ambient';
  var ROOT_CLASS = 'dbn-phase2-v57';

  function install() {
    var motd = document.getElementById('motd');
    if (!motd) return false;

    if (!document.getElementById(STYLE_ID)) {
      var style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = `
#motd.${ROOT_CLASS} {
  position: relative !important;
  isolation: isolate;
}

#motd.${ROOT_CLASS} > .${OVERLAY_CLASS} {
  position: absolute !important;
  inset: 0 !important;
  z-index: -1 !important;
  display: block !important;
  pointer-events: none !important;
  background:
    radial-gradient(ellipse 7% 47% at 50% 20%,
      rgba(0,0,0,.35),
      rgba(0,0,0,.13) 54%,
      transparent 100%),
    radial-gradient(ellipse 49% 35% at 50% 43%,
      rgba(78,0,10,.12),
      transparent 80%),
    linear-gradient(90deg,
      rgba(0,0,0,.56) 0%,
      rgba(0,0,0,.19) 18%,
      rgba(0,0,0,.07) 50%,
      rgba(0,0,0,.19) 82%,
      rgba(0,0,0,.56) 100%),
    linear-gradient(180deg,
      rgba(0,0,0,.20) 0%,
      transparent 16%,
      transparent 72%,
      rgba(0,0,0,.26) 100%);
}

/* Refined category lighting */
#motd.${ROOT_CLASS} .movies-heading {
  filter:
    drop-shadow(0 0 5px rgba(255,40,58,.46))
    drop-shadow(0 0 14px rgba(190,8,26,.20))
    !important;
}

/* Channel counters */
#motd.${ROOT_CLASS} .dbn-motd-section-count-v35 {
  box-shadow:
    0 0 8px rgba(238,23,40,.32),
    inset 0 1px 0 rgba(255,255,255,.09)
    !important;
}

/* Carousel depth and spacing */
#motd.${ROOT_CLASS} .dbn-carousel-shell {
  margin-bottom: 25px !important;
  box-shadow:
    inset 0 1px 0 rgba(255,180,180,.12),
    inset 0 -10px 20px rgba(96,0,12,.20),
    0 9px 23px rgba(0,0,0,.68),
    0 0 13px rgba(218,16,40,.31)
    !important;
}

@media (max-width: 600px) {
  #motd.${ROOT_CLASS} .dbn-carousel-shell {
    margin-bottom: 19px !important;
  }
}
`;
      (document.head || document.documentElement)
        .appendChild(style);
    }

    motd.classList.add(ROOT_CLASS);

    if (!motd.querySelector('.' + OVERLAY_CLASS)) {
      var overlay = document.createElement('div');
      overlay.className = OVERLAY_CLASS;
      overlay.setAttribute('aria-hidden', 'true');
      motd.insertBefore(overlay, motd.firstChild);
    }

    return true;
  }

  if (!install()) {
    var observer = new MutationObserver(function () {
      if (install()) observer.disconnect();
    });

    observer.observe(document.documentElement, {
      childList: true,
      subtree: true
    });
  }
})();
} catch (error) { console.error("[DBN V201] background startup failed:", error); }

/* DBN ADD-ON: BROKEN VIDEO REPORTER V1.1 - NO CHANGES TO EXISTING MODULES */
/* =====================================================================
   DOODOO BUTTCHUMP NETWORK — REPORT BROKEN VIDEO (SAFE TEST ADD-ON)
   Version: Reporter 1.1 | November 25, 2026

   PURPOSE: Add a "REPORT BROKEN VIDEO" button and a Google Forms popup.
   This code DOES NOT replace or modify existing DBN carousels, CSS,
   MOTD, network search, viewer counters, or external JavaScript URL.

   TEST INSTALL:
   1. Keep the WORKING External JavaScript URL untouched.
   2. CyTube > doodootest > Channel Settings > Edit > Javascript.
   3. APPEND this complete block to existing channel Javascript (if any).
   4. Click Save JS and reload; allow channel scripts if prompted.

   To remove: delete only this complete reporter block from the editor.

   Google Form fields configured from the owner's prefilled URL:
     Channel URL  = entry.1917847598
     Video Title  = entry.1930665811
     Video Link   = entry.1375484011
   Nothing is submitted until the viewer submits the Google Form.
   ===================================================================== */
try {
(function DBNReportBrokenVideoSafeV11() {
  'use strict';
  if (window.__DBNReportBrokenVideoSafeV11) return;
  window.__DBNReportBrokenVideoSafeV11 = true;

  var FORM_BASE = 'https://docs.google.com/forms/d/e/1FAIpQLSc58nIxvLBygfC4PB53mw8z0cieOfXyPfJbM7JeDDAf_8X0Cw/viewform';
  var BUTTON_ID = 'dbn-report-broken-video-safe-v11';
  var OVERLAY_ID = 'dbn-report-broken-overlay-safe-v11';
  var STYLE_ID = 'dbn-report-broken-css-safe-v11';

  function nowPlaying() {
    var active = document.querySelector('#queue .queue_active, .queue_active');
    var media = null;
    var jq = window.jQuery || window.$;
    if (active) {
      try {
        if (typeof jq === 'function') media = jq(active).data('media') || null;
        if (!media && active.dataset && active.dataset.media) {
          media = JSON.parse(active.dataset.media);
        }
      } catch (e) { /* CyTube versions expose media differently. */ }
    }
    if (media && media.media && !media.id) media = media.media;

    var title = media && typeof media.title === 'string' ? media.title.trim() : '';
    if (!title && active) {
      var rowTitle = active.querySelector('.qe_title, a, .queue_title');
      if (rowTitle) title = (rowTitle.textContent || '').trim();
    }
    if (!title) {
      var current = document.querySelector('#currenttitle');
      if (current) title = (current.textContent || '').replace(/^Currently Playing\s*:?/i, '').trim();
    }

    var url = '';
    if (media && media.id !== undefined && media.id !== null) {
      var id = String(media.id);
      try {
        if (typeof window.formatURL === 'function') {
          var formatted = window.formatURL(media);
          if (typeof formatted === 'string' && /^https?:\/\//i.test(formatted)) url = formatted;
        }
      } catch (e) { /* Use known provider fallbacks. */ }
      if (!url) {
        switch (String(media.type || '').toLowerCase()) {
          case 'yt': url = 'https://www.youtube.com/watch?v=' + encodeURIComponent(id); break;
          case 'vi': url = 'https://vimeo.com/' + encodeURIComponent(id); break;
          case 'dm': url = 'https://www.dailymotion.com/video/' + encodeURIComponent(id); break;
          case 'gd': url = 'https://drive.google.com/file/d/' + encodeURIComponent(id) + '/view'; break;
          case 'fi': url = /^https?:\/\//i.test(id) ? id : 'File: ' + id; break;
          default: url = (media.type ? String(media.type) + ':' : '') + id;
        }
      }
    }
    if (!url && active) {
      var link = active.querySelector('a[href^="https://"], a[href^="http://"]');
      if (link) url = link.href;
    }
    return {
      title: title || 'Video title unavailable - please describe it below',
      url: url || 'Video URL unavailable - please describe it below'
    };
  }

  function formUrl(embed) {
    var media = nowPlaying();
    var url = new URL(FORM_BASE);
    url.searchParams.set('usp', 'pp_url');
    url.searchParams.set('entry.1917847598', window.location.origin + window.location.pathname);
    url.searchParams.set('entry.1930665811', media.title);
    url.searchParams.set('entry.1375484011', media.url);
    if (embed) url.searchParams.set('embedded', 'true');
    return url.toString();
  }

  function showForm() {
    if (document.getElementById(OVERLAY_ID)) return;
    var focusBefore = document.activeElement;
    var backdrop = document.createElement('div');
    backdrop.id = OVERLAY_ID;
    backdrop.setAttribute('role', 'presentation');
    var dialog = document.createElement('section');
    dialog.className = 'dbn-report-safe-dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', 'Report a broken video');
    var header = document.createElement('div');
    header.className = 'dbn-report-safe-header';
    var title = document.createElement('strong');
    title.textContent = '⚠ REPORT BROKEN VIDEO';
    var close = document.createElement('button');
    close.type = 'button';
    close.className = 'dbn-report-safe-close';
    close.textContent = '✕ Close';
    close.setAttribute('aria-label', 'Close report form');
    header.append(title, close);

    var instruction = document.createElement('div');
    instruction.className = 'dbn-report-safe-note';
    instruction.textContent = 'Channel and current video are filled in when available. Select the problem, then submit the form.';

    var iframe = document.createElement('iframe');
    iframe.className = 'dbn-report-safe-frame';
    iframe.title = 'DBN broken video reporting form';
    iframe.src = formUrl(true);

    var footer = document.createElement('div');
    footer.className = 'dbn-report-safe-footer';
    var helpLink = document.createElement('a');
    helpLink.href = formUrl(false);
    helpLink.target = '_blank';
    helpLink.rel = 'noopener noreferrer';
    helpLink.textContent = 'Form not displaying? Open in a new tab';
    footer.appendChild(helpLink);
    dialog.append(header, instruction, iframe, footer);
    backdrop.appendChild(dialog);

    function dismiss() {
      document.removeEventListener('keydown', keyHandler, true);
      backdrop.remove();
      if (focusBefore && typeof focusBefore.focus === 'function') focusBefore.focus();
    }
    function keyHandler(event) {
      if (event.key === 'Escape') dismiss();
    }
    close.addEventListener('click', dismiss);
    backdrop.addEventListener('click', function (event) {
      if (event.target === backdrop) dismiss();
    });
    document.addEventListener('keydown', keyHandler, true);
    document.body.appendChild(backdrop);
    close.focus();
  }

  function init() {
    if (!document.body || document.getElementById(BUTTON_ID)) return;
    if (!document.getElementById(STYLE_ID)) {
      var style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = '\n' +
        '#'+BUTTON_ID+'{position:fixed!important;bottom:72px!important;right:18px!important;z-index:2147483000!important;background:linear-gradient(180deg,#d22c39,#7e0c17)!important;border:2px solid #ff646a!important;border-radius:9px!important;padding:11px 15px!important;color:#fff!important;font:800 12px/1.3 Arial,sans-serif!important;letter-spacing:.3px!important;box-shadow:0 0 14px #b00000,0 6px 20px #000c!important;cursor:pointer!important}\n' +
        '#'+BUTTON_ID+':hover,#'+BUTTON_ID+':focus-visible{background:#df3342!important;outline:2px solid white!important;outline-offset:2px!important}\n' +
        '#'+OVERLAY_ID+'{position:fixed!important;inset:0!important;z-index:2147483001!important;display:flex!important;align-items:center!important;justify-content:center!important;padding:12px!important;background:#000d!important;box-sizing:border-box!important}\n' +
        '#'+OVERLAY_ID+' *{box-sizing:border-box!important}\n' +
        '#'+OVERLAY_ID+' .dbn-report-safe-dialog{width:min(680px,100%)!important;height:min(87vh,850px)!important;background:#121216!important;border:2px solid #c32133!important;border-radius:11px!important;box-shadow:0 12px 45px #000!important;display:flex!important;flex-direction:column!important;overflow:hidden!important;color:#fff!important;font-family:Arial,sans-serif!important}\n' +
        '#'+OVERLAY_ID+' .dbn-report-safe-header{display:flex!important;align-items:center!important;justify-content:space-between!important;gap:10px!important;padding:12px 16px!important;background:#28080f!important;border-bottom:1px solid #ab2535!important}\n' +
        '#'+OVERLAY_ID+' .dbn-report-safe-header strong{color:#fff!important;font-size:15px!important}\n' +
        '#'+OVERLAY_ID+' .dbn-report-safe-close{padding:7px 10px!important;border:1px solid #97545f!important;border-radius:6px!important;background:#311019!important;color:#fff!important;cursor:pointer!important}\n' +
        '#'+OVERLAY_ID+' .dbn-report-safe-note{padding:8px 16px!important;color:#ecd6d9!important;font-size:12px!important}\n' +
        '#'+OVERLAY_ID+' .dbn-report-safe-frame{width:100%!important;min-height:0!important;flex:1 1 auto!important;background:#fff!important;border:0!important}\n' +
        '#'+OVERLAY_ID+' .dbn-report-safe-footer{padding:10px 16px!important;background:#20070c!important;font-size:12px!important}\n' +
        '#'+OVERLAY_ID+' .dbn-report-safe-footer a{color:#ffb6bd!important;text-decoration:underline!important}\n' +
        '@media(max-width:600px){#'+BUTTON_ID+'{right:8px!important;bottom:62px!important;padding:10px!important;font-size:11px!important}#'+OVERLAY_ID+' .dbn-report-safe-dialog{height:94vh!important}}';
      (document.head || document.documentElement).appendChild(style);
    }
    var button = document.createElement('button');
    button.id = BUTTON_ID;
    button.type = 'button';
    button.textContent = '⚠ REPORT BROKEN VIDEO';
    button.setAttribute('aria-label', 'Report a broken video to DBN');
    button.addEventListener('click', showForm);
    document.body.appendChild(button);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
} catch (error) { console.error("[DBN V201] broken video reporter startup failed:", error); }


/* ====================================================================
   DBN V59 — STATIC, CENTERED BROKEN-VIDEO REPORT BUTTON
   Additive placement correction to the working V58 reporter.
   Moves the existing button into the MOTD under the Community & Support
   section; does not edit any carousel, banner, search, or form logic.
   ==================================================================== */
try {
(function DBNReporterCommunityPlacementV59() {
  'use strict';
  if (window.__DBNReporterCommunityPlacementV59) return;
  window.__DBNReporterCommunityPlacementV59 = true;

  var BUTTON_ID = 'dbn-report-broken-video-safe-v11';
  var WRAPPER_ID = 'dbn-reporter-below-community-v59';
  var STYLE_ID = 'dbn-reporter-static-v59-css';
  var savedButton = null;

  function installStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent =
      '#' + WRAPPER_ID + '{' +
        'display:flex!important;align-items:center!important;' +
        'justify-content:center!important;clear:both!important;' +
        'position:relative!important;width:100%!important;' +
        'box-sizing:border-box!important;margin:24px auto 32px!important;' +
        'padding:0 12px!important;text-align:center!important;' +
        'z-index:5!important;}' +
      '#' + WRAPPER_ID + ' > #' + BUTTON_ID + '{' +
        'position:static!important;inset:auto!important;' +
        'top:auto!important;right:auto!important;bottom:auto!important;left:auto!important;' +
        'float:none!important;transform:none!important;' +
        'margin:0 auto!important;display:inline-flex!important;' +
        'align-items:center!important;justify-content:center!important;' +
        'max-width:100%!important;white-space:normal!important;' +
        'text-align:center!important;}' +
      '@media(max-width:600px){#' + WRAPPER_ID + '{' +
        'margin:18px auto 24px!important;padding:0 10px!important;}}';
    (document.head || document.documentElement).appendChild(style);
  }

  // Heading may be styled inside any kind of MOTD container; don't rely
  // on a guessed class name for the Community & Support window.
  function findCommunityHeading(motd) {
    var candidates = motd.querySelectorAll('h1,h2,h3,h4,h5,h6,strong,b,span,div,p');
    for (var i = candidates.length - 1; i >= 0; i--) {
      var node = candidates[i];
      // Exclude broad ancestor nodes and tolerate either "&" or "AND".
      var value = String(node.textContent || '').replace(/\s+/g, ' ').trim();
      if (/^DBN\s+COMMUNITY\s*(?:&|AND)\s*SUPPORT$/i.test(value)) return node;
    }
    return null;
  }

  function place() {
    var motd = document.getElementById('motd');
    var button = document.getElementById(BUTTON_ID) || savedButton;
    if (!motd || !button) return false;
    savedButton = button;
    installStyle();

    var wrapper = document.getElementById(WRAPPER_ID);
    if (!wrapper) {
      wrapper = document.createElement('div');
      wrapper.id = WRAPPER_ID;
      wrapper.setAttribute('aria-label', 'Report a broken video');
    }

    // Place immediately after the complete Community & Support block if
    // that block can be identified; otherwise place at the end of the MOTD.
    // The support section is the final panel in the user's supplied layout.
    var heading = findCommunityHeading(motd);
    var section = heading;
    if (heading) {
      // Prefer an enclosing support panel, if there is one.
      var ancestor = heading.parentElement;
      while (ancestor && ancestor !== motd) {
        var tokens = (String(ancestor.id || '') + ' ' + String(ancestor.className || '')).toLowerCase();
        if (/(community|support)/.test(tokens) &&
            (ancestor.querySelector('a,img,iframe,button') ||
             ancestor.querySelectorAll('p,div').length > 2)) {
          section = ancestor;
        }
        ancestor = ancestor.parentElement;
      }
      // Use the nearest top-level MOTD block if it actually contains the
      // support content. A standalone heading isn't the whole window.
      if (section === heading) {
        var top = heading;
        while (top.parentElement && top.parentElement !== motd) top = top.parentElement;
        if (top !== heading && top.textContent.trim() !== heading.textContent.trim()) {
          section = top;
        } else {
          section = null;
        }
      }
    }

    if (section && section !== motd && section.parentNode && motd.contains(section)) {
      // Insert beside the full panel, not inside the heading.
      if (wrapper.previousElementSibling !== section || wrapper.parentNode !== section.parentNode) {
        section.parentNode.insertBefore(wrapper, section.nextSibling);
      }
    } else if (wrapper.parentNode !== motd || wrapper !== motd.lastElementChild) {
      motd.appendChild(wrapper);
    }

    if (button.parentNode !== wrapper) wrapper.appendChild(button);
    return true;
  }

  function init() {
    var retryCount = 0;
    var retry = setInterval(function () {
      retryCount++;
      if (place() || retryCount >= 40) clearInterval(retry);
    }, 500);
    place();

    // CyTube may replace MOTD content on reconnect. Reattach the button
    // only when needed, without affecting the rest of the page.
    var queued = false;
    var observer = new MutationObserver(function () {
      var wrapper = document.getElementById(WRAPPER_ID);
      var button = document.getElementById(BUTTON_ID);
      if (wrapper && wrapper.isConnected && button && button.parentNode === wrapper) return;
      if (queued) return;
      queued = true;
      setTimeout(function () { queued = false; place(); }, 80);
    });
    observer.observe(document.body, { childList:true, subtree:true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once:true });
  } else {
    init();
  }
})();
} catch (error) { console.error("[DBN V201] reporter placement startup failed:", error); }

/* ==========================================================
   DBN PRIVATE ADMINISTRATOR-ONLY INTELLIGENT BROADCAST SHUFFLE
   Appended as a separate isolated module; existing V59 features retained.
========================================================== */
/* ==========================================================
   DBN INTELLIGENT BROADCAST SHUFFLE
   Version 140.0 - Server-authoritative, playback-aligned read-only sequence diagnostic; existing features retained

   Admin rank 3+ only; requires CyTube playlistmove permission.
   Upcoming queue only; currently playing video is never moved.
   Recognizes SxxExx, Season/Episode and 1x02 episode titles.
   Preserves episode chronology and maximizes show separation.
   Short clips under the per-channel duration cutoff (default 5:00) are commercials by default.
   Per-channel manual overrides, preview and undo included.
   ========================================================== */
try {
(function () {
    "use strict";
    if (window.DBNIntelligentBroadcastShuffleV146Loaded) return;
    window.DBNIntelligentBroadcastShuffleV146Loaded = true;

    var C = {
        button: "dbn-broadcast-shuffle-button-v1",
        modal: "dbn-broadcast-shuffle-modal-v1",
        style: "dbn-broadcast-shuffle-style-v1",
        commercialSeconds: 300,
        rankRequired: 3,
        moveTimeout: 60000,
        undoPrefix: "dbnBroadcastShuffleUndoV1:",
        overridePrefix: "dbnBroadcastShuffleOverridesV1:"
    };
    var plan = null;
    var applying = false;
    var undoSnapshot = null;
    var diagnosticRunning = false;
    var v127OneMoveMode = false;
    var v165TenMoveTestMode = false;

    function channelName() {
        return window.CHANNEL && CHANNEL.name
            ? String(CHANNEL.name)
            : String(window.location.pathname || "unknown");
    }
    function canonicalStorageChannelName() {
        var name = channelName();
        return name.toLowerCase() === "classic-tv" ? "Classic-TV" : name;
    }
    function getStore(key) {
        if (dbn195IsPairKey(key) && dbn195Marker()) throw Error("Active checkpoint is in IndexedDB; open DBN TV SHUFFLE to restore it first.");
        try { return localStorage.getItem(key); } catch (e) { return null; }
    }
    function setStore(key, value) {
        if (dbn195IsPairKey(key) && dbn195Marker()) return false;
        try { localStorage.setItem(key, value); return true; } catch (e) { return false; }
    }

    // V175: CyTube's requestPlaylist endpoint is empirically rate-limited.
    // Keep the last emission across diagnostics and page refreshes; wait 65s
    // before any shuffle-critical authoritative request.
    var DBN_PLAYLIST_REQUEST_COOLDOWN_MS = 65000;
    var DBN_PLAYLIST_REQUEST_STAMP_KEY = "dbnCyTubePlaylistRequestLastAtV175";
    function dbnLastPlaylistRequestAt() {
        var memoryStamp = Number(window.__DBN_LAST_PLAYLIST_REQUEST_AT__) || 0;
        var storedStamp = Number(getStore(DBN_PLAYLIST_REQUEST_STAMP_KEY)) || 0;
        return Math.max(memoryStamp, storedStamp);
    }
    function markDbnPlaylistRequest() {
        var stamp = Date.now();
        window.__DBN_LAST_PLAYLIST_REQUEST_AT__ = stamp;
        setStore(DBN_PLAYLIST_REQUEST_STAMP_KEY, String(stamp));
        return stamp;
    }
    async function waitForDbnPlaylistRequestCooldown() {
        while (true) {
            var remaining = DBN_PLAYLIST_REQUEST_COOLDOWN_MS - (Date.now() - dbnLastPlaylistRequestAt());
            if (remaining <= 0) return;
            await new Promise(function(resolve) {
                window.setTimeout(resolve, Math.min(remaining + 150, 5000));
            });
        }
    }
    function removeStore(key) {
        if (dbn195IsPairKey(key) && dbn195Marker()) return;
        try { localStorage.removeItem(key); } catch (e) {}
    }
    function allowed() {
        try {
            return !!(window.CLIENT && typeof CLIENT.rank === "number" &&
                CLIENT.rank >= C.rankRequired &&
                typeof window.hasPermission === "function" &&
                window.hasPermission("playlistmove") &&
                window.socket && typeof socket.emit === "function");
        } catch (e) { return false; }
    }
    function parseDuration(value) {
        if (typeof value === "number" && isFinite(value)) return Math.max(0, value);
        if (typeof value !== "string" || !value.trim()) return null;
        var s = value.trim();
        if (/^\d+(?:\.\d+)?$/.test(s)) return Number(s);
        var p = s.split(":");
        if (p.length < 2 || p.length > 3) return null;
        var n = p.map(Number);
        if (n.some(function (v) { return !isFinite(v) || v < 0; })) return null;
        return n.length === 2 ? n[0] * 60 + n[1] : n[0] * 3600 + n[1] * 60 + n[2];
    }
    function queueEntries() {
        if (!window.jQuery) return [];
        var $ = window.jQuery, items = [];
        $("#queue > li.queue_entry").each(function () {
            var li = $(this), media = li.data("media") || {}, uid = li.data("uid");
            if (uid === undefined || uid === null) return;
            items.push({
                uid: String(uid),
                media: media,
                title: String(media.title || li.find(".qe_title").text() || "Untitled video"),
                duration: parseDuration(media.duration),
                element: this
            });
        });
        return items;
    }
    function currentUid() {
        return window.PL_CURRENT === undefined || window.PL_CURRENT === null
            ? null : String(window.PL_CURRENT);
    }
    function upcomingSnapshot() {
        // CyTube's playlist array contains both previously played entries,
        // the active item, and items queued after it. Every entry except
        // PL_CURRENT is eligible for reshuffling. Keep the active UID out
        // of the move-source list and restore it to its original index.
        var current = currentUid();
        if (current === null) throw new Error("CyTube has not identified the current video. No changes were made.");
        var all = queueEntries();
        if (!all.length) throw new Error("The server playlist is empty or the browser queue could not be read.");
        var currentIndex = all.findIndex(function(item) { return String(item.uid) === String(current); });
        if (currentIndex < 0) throw new Error("The currently playing UID was not found in the playlist. The shuffle preview was blocked.");
        var shuffleable = all.filter(function(item) { return String(item.uid) !== String(current); });
        return {
            currentUid: current,
            currentIndex: currentIndex,
            all: all,
            shuffleable: shuffleable,
            upcoming: shuffleable
        };
    }
    function mediaKey(item) {
        var m = item.media || {};
        return m.type && m.id
            ? String(m.type) + ":" + String(m.id)
            : item.title.toLowerCase() + "|" + String(item.duration);
    }
    function overrides() {
        try {
            var value = JSON.parse(getStore(C.overridePrefix + channelName()) || "{}");
            return value && typeof value === "object" ? value : {};
        } catch (e) { return {}; }
    }
    function saveOverride(item, value) {
        var all = overrides(), key = mediaKey(item);
        if (value === "auto") delete all[key];
        else all[key] = value;
        setStore(C.overridePrefix + channelName(), JSON.stringify(all));
    }
    function cleanShow(value) {
        return String(value || "")
            .replace(/\[[^\]]*(?:480p|720p|1080p|2160p|HD|WEB-DL|WEBRip|DVDRip)[^\]]*\]/ig, " ")
            .replace(/\([^)]*(?:480p|720p|1080p|2160p|HD|WEB-DL|WEBRip|DVDRip)[^)]*\)/ig, " ")
            .replace(/\b(?:480p|720p|1080p|2160p|HDTV|WEB-DL|WEBRip|DVDRip|x264|x265)\b/ig, " ")
            .replace(/[\s._-]+$/g, "").replace(/^[\s._-]+/g, "")
            .replace(/[\s._-]+/g, " ").trim().toLowerCase();
    }
    function episodeInfo(title) {
        title = String(title || "");
        // Explicit season/episode formats (including common filename variants).
        var patterns = [
            /\bS(\d{1,2})[\s._-]*E(?:P)?[\s._-]*(\d{1,3})\b/i,
            /\bSeason[\s._-]*(\d{1,2})[\s._-]*(?:Episode|Ep\.?)\s*(\d{1,3})\b/i,
            /\b(\d{1,2})x(\d{1,3})\b/i,
            /\b(\d{1,2})[\s._-]+(?:Episode|Ep\.?)\s*(\d{1,3})\b/i
        ];
        for (var i = 0; i < patterns.length; i++) {
            var match = patterns[i].exec(title);
            if (!match) continue;
            var show = cleanShow(title.slice(0, match.index));
            if (!show) continue;
            return { show: show, season: Number(match[1]), episode: Number(match[2]) };
        }

        // Bare E### format: "The Pink Panther E030 (Jet Pink)".
        // These titles use the E prefix without a season number.
        var bareEpisode = /\bE(\d{1,3})\b/i.exec(title);
        if (bareEpisode) {
            var bareShow = cleanShow(title.slice(0, bareEpisode.index));
            if (bareShow) return { show: bareShow, season: 0, episode: Number(bareEpisode[1]) };
        }

        // Episode-only formats: "Show Name - Episode 18", "Show Name Ep 18".
        var episodeOnly = /\b(?:Episode|Ep\.?)\s*(\d{1,3})\b/i.exec(title);
        if (episodeOnly) {
            var episodeShow = cleanShow(title.slice(0, episodeOnly.index));
            if (episodeShow) return { show: episodeShow, season: 0, episode: Number(episodeOnly[1]) };
        }

        // Compact broadcast numbering: "Show Name 118" (season 1, episode 18)
        // or "Show Name 1012" (season 10, episode 12).
        var compact = /(?:^|[\s._-])(\d{3,4})\s*$/.exec(title);
        if (compact) {
            var digits = compact[1], compactShow = cleanShow(title.slice(0, compact.index));
            if (compactShow) {
                var split = digits.length === 3 ? 1 : 2;
                return { show: compactShow, season: Number(digits.slice(0, split)), episode: Number(digits.slice(split)) };
            }
        }

        // Episode-number suffixes such as "Show Name - 18" or "Show Name_018".
        // This fallback groups episodes by their shared series prefix instead of
        // treating every unrecognized episode as an unrelated one-off video.
        var numbered = /(?:^|[\s._-])(\d{1,3})\s*$/.exec(title);
        if (numbered) {
            var numberedShow = cleanShow(title.slice(0, numbered.index));
            if (numberedShow && numberedShow.length >= 3) {
                return { show: numberedShow, season: 0, episode: Number(numbered[1]) };
            }
        }
        return null;
    }
    // V242: minutes are saved per channel, independently of checkpoint records.
    // The old strict "under five minutes" boundary and explicit overrides are retained.
    function dbn242DurationKey() { return "dbnBroadcastShuffleCommercialMinutesV242:"+canonicalStorageChannelName(); }
    function dbn242CutoffSeconds() {
        var raw=getStore(dbn242DurationKey()), minutes=Number(raw);
        return raw!==null && Number.isInteger(minutes) && minutes>=1 && minutes<=30 ? minutes*60 : C.commercialSeconds;
    }
    function classification(item, saved, cutoffSeconds) {
        var override = saved[mediaKey(item)];
        if (override === "commercial") return "commercial";
        if (override === "program") return "program";
        // Explicitly labeled commercials stay commercials even above the selected cutoff.
        if (/\b(?:commercial|commerical|comercial)\b/i.test(String(item.title || ""))) return "commercial";
        return item.duration !== null && item.duration < (cutoffSeconds===undefined ? dbn242CutoffSeconds() : cutoffSeconds)
            ? "commercial" : "program";
    }
    function shuffled(items) {
        var a = items.slice();
        for (var i = a.length - 1; i > 0; i--) {
            var j = Math.floor(Math.random() * (i + 1)), t = a[i];
            a[i] = a[j]; a[j] = t;
        }
        return a;
    }
    function orderPrograms(programs) {
        var map = Object.create(null), groups = [];
        programs.forEach(function (item, index) {
            var ep = episodeInfo(item.title);
            var key = ep ? "show:" + ep.show : "single:" + item.uid;
            if (!map[key]) {
                map[key] = { key: key, last: -1000000, items: [] };
                groups.push(map[key]);
            }
            item.episode = ep;
            item.originalIndex = index;
            map[key].items.push(item);
        });
        groups.forEach(function (g) {
            g.items.sort(function (a, b) {
                if (a.episode && b.episode) {
                    if (a.episode.season !== b.episode.season) return a.episode.season - b.episode.season;
                    if (a.episode.episode !== b.episode.episode) return a.episode.episode - b.episode.episode;
                }
                return a.originalIndex - b.originalIndex;
            });
        });
        var result = [];
        while (true) {
            var remaining = groups.filter(function (g) { return g.items.length; });
            if (!remaining.length) break;

            // Prefer a show only after at least two other programs have appeared.
            // If that is impossible, relax to one intervening program, then no
            // immediate repeat, and finally allow a repeat only when unavoidable.
            var candidates = remaining.filter(function (g) {
                return result.length - g.last > 2;
            });
            if (!candidates.length) {
                candidates = remaining.filter(function (g) {
                    return result.length - g.last > 1;
                });
            }
            if (!candidates.length) {
                candidates = remaining.filter(function (g) {
                    return result.length - g.last > 0;
                });
            }
            if (!candidates.length) candidates = remaining;

            // Select the group with the most episodes still waiting. This spreads
            // multi-episode shows across the full run instead of exhausting every
            // one-off title before returning to them.
            var largest = Math.max.apply(null, candidates.map(function (g) {
                return g.items.length;
            }));
            candidates = candidates.filter(function (g) {
                return g.items.length === largest;
            });
            var oldest = Math.min.apply(null, candidates.map(function (g) {
                return g.last;
            }));
            var tied = candidates.filter(function (g) { return g.last === oldest; });
            var chosen = tied[Math.floor(Math.random() * tied.length)];

            result.push(chosen.items.shift());
            chosen.last = result.length;
        }
        return result;
    }
    function makePlan(snapshot) {
        var saved = overrides(), programs = [], ads = [], commercialSeconds=dbn242CutoffSeconds();
        snapshot.shuffleable.forEach(function (item) {
            item.kind = classification(item, saved, commercialSeconds);
            (item.kind === "commercial" ? ads : programs).push(item);
        });
        var programOrder = orderPrograms(programs), adOrder = shuffled(ads);
        var gaps = Math.max(0, programOrder.length - 1), buckets = [];
        for (var i = 0; i < gaps; i++) buckets.push([]);
        if (gaps > 0 && adOrder.length > 0) {
            adOrder.forEach(function (ad, index) {
                var gapIndex = adOrder.length <= gaps
                    ? Math.floor((index + 0.5) * gaps / adOrder.length)
                    : Math.floor(index * gaps / adOrder.length);
                gapIndex = Math.max(0, Math.min(gaps - 1, gapIndex));
                buckets[gapIndex].push(ad);
            });
            buckets = buckets.map(shuffled);
        }
        var order = [];
        if (programOrder.length === 0) {
            order = adOrder.slice();
        } else {
            programOrder.forEach(function (item, index) {
                order.push(item);
                if (index < buckets.length) buckets[index].forEach(function (ad) { order.push(ad); });
            });
            if (programOrder.length === 1) adOrder.forEach(function (ad) { order.push(ad); });
        }
        var bucketSizes = buckets.map(function (bucket) { return bucket.length; });
        var adjacentCommercialPairs = 0;
        for (var oi = 1; oi < order.length; oi++) {
            if (order[oi - 1].kind === "commercial" && order[oi].kind === "commercial") adjacentCommercialPairs++;
        }
        // When commercials do not outnumber the available gaps, each commercial
        // must occupy a distinct gap. This makes adjacent commercials impossible.
        if (ads.length <= gaps && adjacentCommercialPairs !== 0) {
            throw new Error("The broadcast order could not separate every commercial. The preview was blocked.");
        }
        var balanced = programs.length === ads.length + 1;
        var warning = "";
        if (!balanced) {
            var placement;
            if (ads.length === 0) {
                placement = "No commercials detected. Raise the duration cutoff or manually classify individual clips.";
            } else if (programOrder.length === 0) {
                placement = "No programs were detected among the videos being shuffled, so all eligible entries will be shuffled together.";
            } else if (programOrder.length === 1) {
                placement = "Only one program was detected among the videos being shuffled, so all commercials will follow it.";
            } else if (ads.length < gaps) {
                placement = "The commercials will be spread across the full shuffled playlist, leaving evenly spaced gaps without a commercial.";
            } else {
                placement = "The commercials will be divided as evenly as possible among the available gaps between programs.";
            }
            warning = "COUNT IMBALANCE — " + programs.length + " programs and " + ads.length +
                " commercials among " + snapshot.shuffleable.length +
                " videos being shuffled. Every eligible video will still be included. " + placement;
        }
        return {
            currentUid:snapshot.currentUid,
            currentIndex:snapshot.currentIndex,
            commercialSeconds:commercialSeconds,
            source:snapshot.shuffleable,
            order:order,
            programs:programs,
            commercials:ads,
            buckets:buckets,
            bucketSizes:bucketSizes,
            balanced:balanced,
            warning:warning
        };
    }
    function addStyles() {
        if (document.getElementById(C.style)) return;
        var style = document.createElement("style");
        style.id = C.style;
        style.textContent = `
#${C.button}{margin-left:7px;border:1px solid #ff3838;border-radius:5px;padding:6px 11px;color:#fff;background:linear-gradient(180deg,#b80000,#4b0000);box-shadow:0 0 9px rgba(255,0,0,.65),inset 0 1px 2px rgba(255,255,255,.15);font-weight:900;letter-spacing:.5px;text-shadow:0 0 5px #f00;cursor:pointer}
#${C.button}:hover{background:linear-gradient(180deg,#e00000,#650000);box-shadow:0 0 15px rgba(255,0,0,.9)}
#${C.modal}{position:fixed;inset:0;z-index:1000000;display:none;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;background:rgba(0,0,0,.82);color:#f4eaea;font-family:Arial,sans-serif}
#${C.modal} .dbn-bs-panel{width:min(1400px,98vw);height:calc(100vh - 24px);height:calc(100dvh - 24px);max-height:calc(100vh - 24px);max-height:calc(100dvh - 24px);display:flex;flex-direction:column;overflow-y:auto;overscroll-behavior:contain;border:2px solid #b40000;border-radius:9px;background:#100707;box-shadow:0 0 18px rgba(255,0,0,.55),0 0 45px rgba(0,0,0,.9)}
#${C.modal} .dbn-bs-head{position:relative;flex:0 0 auto;padding:9px 104px 9px 14px;border-bottom:1px solid #651010;background:linear-gradient(90deg,#300707,#120707)}
#${C.modal} .dbn-bs-version{position:absolute;top:10px;right:13px;padding:5px 8px;border:1px solid #ff3838;border-radius:4px;background:#190707;color:#fff;font-size:12px;font-weight:900;letter-spacing:.7px;text-shadow:0 0 6px #f00;box-shadow:0 0 8px rgba(255,0,0,.45)}
#${C.modal} .dbn-bs-title{color:#ff4545;font-size:20px;font-weight:900;letter-spacing:1.2px;text-shadow:0 0 8px #f00}
#${C.modal} .dbn-bs-subtitle{margin-top:4px;color:#c9aaaa;font-size:11px;letter-spacing:.7px}
#${C.modal} .dbn-bs-stats{display:flex;flex:0 0 auto;flex-wrap:wrap;gap:5px;padding:6px 12px;border-bottom:1px solid #3b1717}
#${C.modal} .dbn-bs-stat{padding:5px 8px;border:1px solid #482020;border-radius:5px;background:#1b0c0c;color:#fff;font-size:12px}
#${C.modal} .dbn-bs-stat strong{color:#ff5555;font-size:16px;margin-right:5px}
#${C.modal} .dbn-bs-warning{margin:4px 12px 0;padding:6px 8px;border-left:3px solid #d68a22;background:#211607;color:#f0d7a9;font-size:12px}
#${C.modal} .dbn-bs-list-wrap{flex:1 1 auto;min-height:clamp(130px,35vh,290px);overflow-y:auto;overscroll-behavior:contain;padding:6px 12px 10px}
#${C.modal} .dbn-bs-row{display:grid;grid-template-columns:44px minmax(0,1fr) 70px 120px;align-items:center;gap:8px;padding:6px 8px;border-bottom:1px solid #2b1717;background:#160b0b;font-size:12px}
#${C.modal} .dbn-bs-row:nth-child(even){background:#1d0d0d}
#${C.modal} .dbn-bs-index{color:#a77c7c;text-align:right;font-variant-numeric:tabular-nums}
#${C.modal} .dbn-bs-name{min-width:0;overflow-wrap:anywhere;color:#f7eeee;font-size:14px;line-height:1.3}
#${C.modal} .dbn-bs-detection{display:block;margin-top:4px;font-size:10px;font-weight:700;letter-spacing:.35px;color:#ffb0b0}
#${C.modal} .dbn-bs-detection.is-commercial{color:#ff6868}
#${C.modal} .dbn-bs-detection.is-program{color:#b8d9b8}
#${C.modal} .dbn-bs-duration{color:#c9a9a9;text-align:right;white-space:nowrap}
#${C.modal} .dbn-bs-kind{width:100%;padding:5px;border:1px solid #633030;border-radius:4px;background:#0d0808;color:#fff;font-size:11px}
#${C.modal} .dbn-bs-foot{display:flex;flex:0 0 auto;flex-wrap:wrap;justify-content:flex-end;align-items:center;gap:5px;padding:7px 12px;border-top:1px solid #651010;background:#160909}
#${C.modal} .dbn-bs-cutoff{display:grid;grid-template-columns:minmax(190px,auto) minmax(120px,1fr) auto;gap:5px 12px;align-items:center;flex:0 0 auto;padding:7px 12px;background:#1b1010;border-bottom:1px solid #653131;color:#fff}
#${C.modal} .dbn-bs-cutoff label{font-weight:800;font-size:12px;line-height:1.3}
#${C.modal} .dbn-bs-cutoff input[type=range]{width:100%;min-width:0;margin:0;accent-color:#ee4242;cursor:pointer}
#${C.modal} .dbn-bs-cutoff output{padding:4px 8px;min-width:100px;border:1px solid #ff5555;border-radius:4px;background:#491414;color:#fff;font-weight:800;text-align:center;font-variant-numeric:tabular-nums}
#${C.modal} .dbn-bs-cutoff-hint{grid-column:1/-1;color:#d7baba;font-size:11px;line-height:1.35}
#${C.modal} .dbn-bs-tools{flex:1 0 100%;min-width:0;color:#e6caca}
#${C.modal} .dbn-bs-tools>summary{cursor:pointer;font-weight:800;font-size:12px;padding:5px 0;color:#ffc1c1}
#${C.modal} .dbn-bs-tools-body{display:flex;flex-wrap:wrap;gap:6px;align-items:center;max-height:26vh;overflow-y:auto;overscroll-behavior:contain;padding:6px 2px}
#${C.modal} .dbn-bs-tools-body>details{flex:1 0 95%;margin:4px 2px!important}
#${C.modal} .dbn-bs-timers{flex:0 0 auto;display:grid;grid-template-columns:minmax(110px,1fr) minmax(120px,1fr) minmax(190px,2fr);gap:6px;padding:5px 12px;border-bottom:1px solid #3b1717;background:#0d0707;align-items:center}
#${C.modal} .dbn-bs-timer-card{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 9px;padding:4px 8px;border:1px solid #713030;border-radius:4px;background:#1b0c0c}
#${C.modal} .dbn-bs-timer-caption{color:#ff7777;font-size:10px;font-weight:900;letter-spacing:.3px}
#${C.modal} .dbn-bs-timer-value{color:#fff;font-size:17px;font-weight:900;font-variant-numeric:tabular-nums}
#${C.modal} .dbn-bs-timer-progress{color:#d7baba;font-size:11px;line-height:1.35}
#${C.modal} .dbn-bs-action{border:1px solid #793030;border-radius:5px;padding:8px 12px;background:#2a1111;color:#fff;font-weight:700;cursor:pointer}
#${C.modal} .dbn-bs-action.primary{border-color:#ff3535;background:linear-gradient(180deg,#bd0000,#5a0000);box-shadow:0 0 9px rgba(255,0,0,.45)}
#${C.modal} .dbn-bs-run-controls{display:flex;flex:0 0 auto;flex-wrap:wrap;gap:8px;align-items:center;padding:5px 12px;border-bottom:1px solid #653131;background:#170b0b}
#${C.modal} .dbn-bs-run-controls button{min-height:30px;min-width:95px;white-space:nowrap;font-size:13px}
#${C.modal} .dbn-bs-play-pause:not(:disabled){border-color:#609879;background:#183b2a;color:#c9f4d7}
#${C.modal} .dbn-bs-play-pause[data-phase="running"]:not(:disabled){border-color:#e1ad54;background:#3c2b13;color:#ffdda0}
#${C.modal} .dbn-bs-stop:not(:disabled){border-color:#ff515b;background:#541319;color:#ffb5b9}
#${C.modal} .dbn-bs-run-state{flex:1 1 170px;color:#e0c7c7;font-size:11px;font-weight:700;line-height:1.35}
#${C.modal} .dbn-bs-action:disabled{opacity:.45;cursor:not-allowed}
#${C.modal} .dbn-bs-status{flex:1 0 100%;margin:0 0 2px;align-self:center;color:#d7baba;font-size:11px}
@media(max-width:620px){#${C.modal}{padding:5px}#${C.modal} .dbn-bs-panel{width:100%;height:calc(100dvh - 10px);max-height:calc(100dvh - 10px)}#${C.modal} .dbn-bs-head{padding-right:75px}#${C.modal} .dbn-bs-title{font-size:15px}#${C.modal} .dbn-bs-version{right:5px;top:6px}#${C.modal} .dbn-bs-cutoff{grid-template-columns:minmax(0,1fr) auto}#${C.modal} .dbn-bs-cutoff label{grid-column:1/-1}#${C.modal} .dbn-bs-timers{grid-template-columns:1fr 1fr}#${C.modal} .dbn-bs-timer-progress{grid-column:1/-1}#${C.modal} .dbn-bs-row{grid-template-columns:30px minmax(0,1fr) 58px;gap:5px}#${C.modal} .dbn-bs-kind{grid-column:2/4}#${C.modal} .dbn-bs-name{font-size:13px}#${C.modal} .dbn-bs-action{font-size:11px;padding:6px 8px}}
        `;
        document.head.appendChild(style);
    }
    function timeText(seconds) {
        if (seconds === null || seconds === undefined) return "Unknown";
        var total = Math.floor(seconds), mins = Math.floor(total / 60), sec = total % 60;
        var hrs = Math.floor(mins / 60);
        mins %= 60;
        return hrs ? hrs + ":" + String(mins).padStart(2,"0") + ":" + String(sec).padStart(2,"0")
            : mins + ":" + String(sec).padStart(2,"0");
    }
    var dbn192Speed="Turbo";
    var dbn192Floors={Standard:500,Fast:250,Turbo:150};
    // V228: UI requests are cooperative. Only the move engine can reach a safe boundary.
    // No socket cancellation, no queue mutation from click handlers, no fresh target on resume.
    var dbn228Run=null,dbn228ResumeChannel=null;
    function dbn228NewControl(channel,controlled) {
        return {channel:channel,controlled:controlled,phase:"preparing",pausedAt:null,pausedMs:0,wake:null,userStopped:false};
    }
    function dbn228PausedMs(run) {
        return run.pausedMs+(run.pausedAt===null?0:Math.max(0,Date.now()-run.pausedAt));
    }
    function dbn228Phase(run,phase) {
        if(run.phase==="paused" && phase!=="paused" && run.pausedAt!==null){
            run.pausedMs+=Math.max(0,Date.now()-run.pausedAt);run.pausedAt=null;
        }
        if(phase==="paused"&&run.pausedAt===null)run.pausedAt=Date.now();
        run.phase=phase;
        dbn228RenderControls();
        if(phase!=="paused"&&run.wake){var wake=run.wake;run.wake=null;wake();}
    }
    function dbn228RenderControls() {
        var modal=document.getElementById(C.modal);if(!modal)return;
        var play=modal.querySelector(".dbn-bs-play-pause"),stop=modal.querySelector(".dbn-bs-stop"),label=modal.querySelector(".dbn-bs-run-state");
        if(!play||!stop||!label)return;
        var run=dbn228Run,phase=run?run.phase:"idle";
        var cutoff=modal.querySelector(".dbn-bs-commercial-minutes");
        if(cutoff)cutoff.disabled=!!run;
        var resumable=!run && dbn228ResumeChannel===canonicalStorageChannelName() && allowed();
        var active=!!run && !run.controlled;
        play.disabled=!(resumable || active&&(phase==="running"||phase==="paused"));
        stop.disabled=!(active&&(phase==="running"||phase==="pausing"||phase==="paused"));
        play.setAttribute("data-phase",phase);
        play.textContent=phase==="running"?"Ⅱ Pause":phase==="paused"||resumable?"▶ Resume":phase==="pausing"?"Pausing…":"▶ Play / Pause";
        label.textContent=run&&run.controlled?"Controlled diagnostic — automatic stop at its test limit.":({
            preparing:"Verifying saved target and server queue before moving.",
            running:"Running — pause or stop safely after the current move.",
            pausing:"Pausing — waiting for the current move or safety check.",
            paused:"Paused — progress saved. Do not edit the playlist.",
            stopping:"Stopping — settling and saving confirmed progress.",
            verifying:"All moves sent — completing the final read-only verification."
        }[phase]||(resumable?"Stopped safely — Resume continues the saved shuffle.":"Start or resume a shuffle to enable controls."));
    }
    function dbn228PlayPause() {
        var run=dbn228Run;
        if(!run){
            if(dbn228ResumeChannel===canonicalStorageChannelName()&&allowed())runFullShuffleFromCheckpoint();
            return;
        }
        if(run.controlled||!allowed()||run.channel!==canonicalStorageChannelName())return;
        if(run.phase==="running")dbn228Phase(run,"pausing");
        else if(run.phase==="paused")dbn228Phase(run,"running");
    }
    function dbn228Stop() {
        var run=dbn228Run;
        if(!run||run.controlled||!["running","pausing","paused"].includes(run.phase))return;
        dbn228Phase(run,"stopping");
    }
    function createModal() {
        var old = document.getElementById(C.modal);
        if (old) return old;
        addStyles();
        var modal = document.createElement("div");
        modal.id = C.modal;
        modal.innerHTML = `
<div class="dbn-bs-panel" role="dialog" aria-modal="true" aria-label="DBN Intelligent Broadcast Shuffle">
 <div class="dbn-bs-head"><div class="dbn-bs-version">V242</div><div class="dbn-bs-title">DBN INTELLIGENT BROADCAST SHUFFLE</div><div class="dbn-bs-subtitle">PRIVATE ADMINISTRATOR BROADCAST CONTROL • UPCOMING QUEUE ONLY</div></div>
 <div class="dbn-bs-stats"></div>
 <div class="dbn-bs-cutoff"><label for="dbn-bs-commercial-minutes">Commercial duration cutoff</label><input id="dbn-bs-commercial-minutes" class="dbn-bs-commercial-minutes" type="range" min="1" max="30" step="1" value="5" aria-describedby="dbn-bs-commercial-hint"><output for="dbn-bs-commercial-minutes" class="dbn-bs-commercial-value">Under 5 min</output><div id="dbn-bs-commercial-hint" class="dbn-bs-cutoff-hint">1–30 minutes • shorter videos are auto-classified as commercials. Explicit commercial titles and manual overrides take priority. Saved for this channel; new previews only.</div></div>
 <div class="dbn-bs-timers"><div class="dbn-bs-timer-card"><span class="dbn-bs-timer-caption">ELAPSED</span><span class="dbn-bs-elapsed dbn-bs-timer-value">00:00:00</span></div><div class="dbn-bs-timer-card"><span class="dbn-bs-timer-caption">ETA</span><span class="dbn-bs-eta dbn-bs-timer-value">Waiting to start</span></div><div class="dbn-bs-timer-progress"><span class="dbn-bs-move-progress">Moves: 0 / 0</span> · <span class="dbn-bs-batch-progress">Batches verified: 0 / 0</span> · <span class="dbn-bs-failed-progress">Failed batches: 0</span></div></div><div class="dbn-bs-run-controls"><button type="button" class="dbn-bs-action dbn-bs-play-pause" disabled aria-label="Play or pause shuffle">▶ Play / Pause</button><button type="button" class="dbn-bs-action dbn-bs-stop" disabled aria-label="Stop shuffle safely">■ Stop</button><div class="dbn-bs-run-state" role="status" aria-live="polite">Start or resume a shuffle to enable controls.</div></div><div class="dbn-bs-warning" style="display:none"></div><div class="dbn-bs-list-wrap"></div>
 <div class="dbn-bs-foot"><div class="dbn-bs-status">Ready</div><button type="button" class="dbn-bs-action dbn-bs-undo" disabled>UNDO DISABLED IN READ-ONLY DIAGNOSTIC</button><button type="button" class="dbn-bs-action dbn-bs-diagnostic" style="border:1px solid #ff3838;color:#fff;background:#190707;font-weight:900">READ-ONLY QUEUE DIAGNOSTIC</button><button type="button" class="dbn-bs-action dbn-bs-identity-check" style="border:1px solid #ff3838;color:#fff;background:#190707;font-weight:900">READ-ONLY SOCKET IDENTITY CHECK</button><button type="button" class="dbn-bs-action dbn-bs-event-activity" style="border:1px solid #ff3838;color:#fff;background:#190707;font-weight:900">READ-ONLY SOCKET EVENT ACTIVITY CHECK</button><button type="button" class="dbn-bs-action dbn-bs-direct-listener" style="border:1px solid #ff3838;color:#fff;background:#190707;font-weight:900">READ-ONLY DIRECT LISTENER COMPARISON</button><button type="button" class="dbn-bs-action dbn-bs-identity" style="border:1px solid #ff3838;color:#fff;background:#190707;font-weight:900">V164 SOCKET IDENTITY DETAILS</button><button type="button" class="dbn-bs-action dbn-bs-socket-monitor" style="border:1px solid #ff3838;color:#fff;background:#190707;font-weight:900">READ-ONLY SOCKET MONITOR</button><button type="button" class="dbn-bs-action dbn-bs-one-move-monitor" style="border:1px solid #ffb000;color:#fff;background:#241600;font-weight:900">ONE-MOVE SOCKET DIAGNOSTIC</button><button type="button" class="dbn-bs-action dbn-bs-ten-move-test" style="border:1px solid #ffb000;color:#fff;background:#241600;font-weight:900">TEN-MOVE CONTROLLED TEST</button><button type="button" class="dbn-bs-action dbn-bs-playback-trace" style="border:1px solid #ffb000;color:#fff;background:#241600;font-weight:900">ONE-MOVE PLAYBACK TRACE</button><button type="button" class="dbn-bs-action dbn-bs-resume" style="border:1px solid #ffb000;color:#fff;background:#241600;font-weight:900">RESUME SAVED SHUFFLE</button><button type="button" class="dbn-bs-action dbn-bs-rebase-target" style="border:1px solid #ffb000;color:#fff;background:#241600;font-weight:900" disabled>SAVE FRESH TARGET ONLY — NO MOVES</button><button type="button" class="dbn-bs-action dbn-bs-fresh">START FRESH SHUFFLE</button><button type="button" class="dbn-bs-action dbn-bs-export">EXPORT SAVED CHECKPOINT</button><label style="color:#fff;display:inline-flex;flex-wrap:wrap;align-items:center;gap:8px;font-weight:700">Shuffle speed <select aria-label="Shuffle speed" class="dbn-bs-speed" style="color:#fff !important;background:#241010 !important;border:1px solid #ff3838 !important;border-radius:5px;padding:6px 10px;width:auto;min-width:170px;height:auto;font-weight:700;color-scheme:dark"><option value="Standard" style="color:#fff;background:#241010">Standard (500 ms)</option><option value="Fast" style="color:#fff;background:#241010">Fast (250 ms)</option><option value="Turbo" selected style="color:#fff;background:#241010">Turbo (150 ms)</option></select><span class="dbn-bs-speed-current" aria-live="polite" style="color:#fff;background:#491414;border:1px solid #ff3838;border-radius:5px;padding:5px 9px">Selected: Turbo (150 ms)</span></label><button type="button" class="dbn-bs-action dbn-bs-idb">BACK UP CHECKPOINTS TO INDEXEDDB</button><button type="button" class="dbn-bs-action dbn-bs-storage">MANAGE CHECKPOINT STORAGE</button><button type="button" class="dbn-bs-action dbn-bs-checkpoint-status">VIEW CHECKPOINT STATUS</button><button type="button" class="dbn-bs-action dbn-bs-last-report">VIEW LAST SHUFFLE REPORT</button><button type="button" class="dbn-bs-action dbn-bs-reconcile">INSPECT / RECOVER MISSING VIDEOS</button><button type="button" class="dbn-bs-action dbn-bs-close">CLOSE</button><button type="button" class="dbn-bs-action primary dbn-bs-apply" disabled>GENERATE A PREVIEW FIRST</button></div>
</div>`;
        modal.addEventListener("click", function (e) { if (e.target === modal) hideModal(); });
        modal.querySelector(".dbn-bs-close").addEventListener("click", hideModal);
        modal.querySelector(".dbn-bs-play-pause").addEventListener("click",dbn228PlayPause);
        modal.querySelector(".dbn-bs-stop").addEventListener("click",dbn228Stop);
        modal.querySelector(".dbn-bs-last-report").addEventListener("click",dbn184View);
        modal.querySelector(".dbn-bs-reconcile").addEventListener("click",dbn184Reconcile);
        modal.querySelector(".dbn-bs-rebase-target").addEventListener("click", saveFreshTargetOnlyV173);
        modal.querySelector(".dbn-bs-resume").addEventListener("click", runFullShuffleFromCheckpoint);
        modal.querySelector(".dbn-bs-fresh").addEventListener("click", function(){ if(!plan){alert("Generate a preview first.");return;} startReviewedPlanFromCheckpoint(true); });
        modal.querySelector(".dbn-bs-export").addEventListener("click", dbn182Export);
        modal.querySelector(".dbn-bs-storage").addEventListener("click", dbn190Manage);
        modal.querySelector(".dbn-bs-idb").addEventListener("click", dbn192Backup);
        var speedSelect = modal.querySelector(".dbn-bs-speed");
        var speedCurrent = modal.querySelector(".dbn-bs-speed-current");
        speedSelect.value = dbn192Speed;
        function updateSpeedDisplay(){
            dbn192Speed = Object.prototype.hasOwnProperty.call(dbn192Floors,speedSelect.value) ? speedSelect.value : "Turbo";
            speedCurrent.textContent = "Selected: " + dbn192Speed + " (" + dbn192Floors[dbn192Speed] + " ms)";
        }
        speedSelect.addEventListener("change",updateSpeedDisplay);
        updateSpeedDisplay();
        modal.querySelector(".dbn-bs-checkpoint-status").addEventListener("click", dbn182Status);

        modal.querySelector(".dbn-bs-apply").addEventListener("click", startReviewedPlanFromCheckpoint);
        modal.querySelector(".dbn-bs-diagnostic").addEventListener("click", runV116CheckpointDiagnosticV119);
        modal.querySelector(".dbn-bs-socket-monitor").addEventListener("click", runReadOnlySocketDiagnostic);
        modal.querySelector(".dbn-bs-identity-check").addEventListener("click", runV158SocketIdentityDiagnostic);
        modal.querySelector(".dbn-bs-event-activity").addEventListener("click", runV160SocketEventActivityDiagnostic);
        modal.querySelector(".dbn-bs-direct-listener").addEventListener("click", runV162DirectListenerComparison);
        modal.querySelector(".dbn-bs-identity").addEventListener("click", runV164SocketIdentityDetails);
        modal.querySelector(".dbn-bs-one-move-monitor").addEventListener("click", runV127OneMoveSocketDiagnostic);
        modal.querySelector(".dbn-bs-ten-move-test").addEventListener("click", runV165TenMoveControlledTest);
        modal.querySelector(".dbn-bs-playback-trace").addEventListener("click", runV167OneMovePlaybackTrace);
        modal.querySelector(".dbn-bs-undo").disabled = true;
        dbn200AddPrivateDiagnostics(modal);
        dbn242ArrangeFooter(modal);
        dbn242BindCutoff(modal);
        document.body.appendChild(modal);
        dbn228RenderControls();
        return modal;
    }
    // V242: keep the original button elements and listeners; tuck the less-used
    // recovery / diagnostic / storage tools under a collapsed disclosure.
    function dbn242ArrangeFooter(modal) {
        var foot=modal.querySelector(".dbn-bs-foot");
        var tools=document.createElement("details"), summary=document.createElement("summary"), body=document.createElement("div");
        tools.className="dbn-bs-tools"; summary.textContent="More tools — diagnostics, backups & recovery";
        body.className="dbn-bs-tools-body";
        var keep=".dbn-bs-status,.dbn-bs-apply,.dbn-bs-fresh,.dbn-bs-resume,.dbn-bs-close";
        Array.from(foot.children).forEach(function(el){
            if(!el.matches(keep) && !el.querySelector(".dbn-bs-speed"))body.appendChild(el);
        });
        tools.append(summary,body);foot.appendChild(tools);
    }
    function dbn242LabelCutoff(modal, minutes) {
        modal.querySelector(".dbn-bs-commercial-value").textContent="Under "+minutes+" min";
        modal.querySelector(".dbn-bs-commercial-minutes").setAttribute("aria-valuetext","Under "+minutes+" minutes");
    }
    function dbn242SyncCutoff(modal, seconds) {
        var minutes=seconds/60;
        modal.querySelector(".dbn-bs-commercial-minutes").value=String(minutes);
        dbn242LabelCutoff(modal,minutes);
    }
    function dbn242BindCutoff(modal) {
        var slider=modal.querySelector(".dbn-bs-commercial-minutes");
        dbn242SyncCutoff(modal,dbn242CutoffSeconds());
        slider.addEventListener("input",function(){dbn242LabelCutoff(modal,Number(slider.value));});
        // Recalculate once on release (or keyboard change), not on every drag tick.
        slider.addEventListener("change",function(){
            if(!allowed()||applying||diagnosticRunning||dbn181PreflightBusy||dbn198Busy||dbn228Run){
                dbn242SyncCutoff(modal,plan?plan.commercialSeconds:dbn242CutoffSeconds());return;
            }
            var minutes=Number(slider.value),key=dbn242DurationKey();
            if(!Number.isInteger(minutes)||minutes<1||minutes>30||
                !setStore(key,String(minutes))||getStore(key)!==String(minutes)){
                dbn242SyncCutoff(modal,dbn242CutoffSeconds());status("Could not save commercial duration for this channel.");return;
            }
            // No checkpoint writes and no playlist moves: only the fresh preview changes.
            try {
                plan=makePlan(upcomingSnapshot());renderPlan(plan);
                status("Commercial cutoff saved: under "+minutes+" min • preview updated • no moves sent");
            } catch(e) {
                plan=null;modal.querySelector(".dbn-bs-apply").disabled=true;
                modal.querySelector(".dbn-bs-fresh").disabled=true;modal.querySelector(".dbn-bs-rebase-target").disabled=true;
                status("Preview unavailable: "+String(e.message||e)+". Close and reopen Advanced Settings.");
            }
        });
    }
    function status(message) {
        var modal = document.getElementById(C.modal);
        if (modal) modal.querySelector(".dbn-bs-status").textContent = message;
    }
    function showModal() {
        createModal().style.display = "flex";
        document.body.style.overflow = "hidden";
    }
    function hideModal() {
        var modal = document.getElementById(C.modal);
        if (modal) modal.style.display = "none";
        document.body.style.overflow = "";
    }
    function readUndo() {
        if (undoSnapshot && undoSnapshot.purpose === "V110 pre-shuffle snapshot") return undoSnapshot;
        undoSnapshot = null;
        try {
            var value = JSON.parse(getStore(C.undoPrefix + channelName()) || "null");
            if (value && Array.isArray(value.order) &&
                value.purpose === "V110 pre-shuffle snapshot") undoSnapshot = value;
        } catch (e) {}
        return undoSnapshot;
    }
    function updateUndoButton() {
        var modal = document.getElementById(C.modal);
        if (!modal) return;
        var button = modal.querySelector(".dbn-bs-undo");
        if (button) button.disabled = applying || diagnosticRunning || !readUndo();
    }

    async function testFirstRecoveryMove() {
        alert("V86 is read-only. No moveMedia request can be sent from this diagnostic build.");
        return;
    }

    async function copyQueueDiagnostic() {
        alert("The V89 recovery handler is disabled in V104. Use the preview-approved shuffle or the UNDO SHUFFLE control.");
        return;
    }

    function runV164SocketIdentityDetails() {
        var sock=window.socket;
        var manager=sock&&(sock.io||sock.manager), engine=manager&&manager.engine;
        var key=C.undoPrefix+canonicalStorageChannelName()+":v157-execution-journal";
        var journal=null,error="";
        try{var raw=getStore(key);journal=raw?JSON.parse(raw):null;}catch(e){error=String(e&&e.message||e);}
        var events=journal&&Array.isArray(journal.events)?journal.events.slice(-8):[];
        var rows=events.map(function(e){
            return [e.n,e.type,e.move||"",e.detail||"",
                "window="+(e.socketConnected?"connected":"disconnected")+"/"+(e.socketId||"none"),
                "run="+(e.runSocketConnected===true?"connected":e.runSocketConnected===false?"disconnected":"not-recorded")+"/"+(e.runSocketId||"none"),
                "same="+(e.runSocketIsWindowSocket===true?"yes":e.runSocketIsWindowSocket===false?"NO":"not-recorded"),
                "managerSame="+(e.runSocketManagerIsWindowManager===true?"yes":e.runSocketManagerIsWindowManager===false?"NO":"?"),
                "engineSame="+(e.runSocketEngineIsWindowEngine===true?"yes":e.runSocketEngineIsWindowEngine===false?"NO":"?"),
                "runEngine="+(e.runSocketEngineId||"none"),"windowEngine="+(e.windowSocketEngineId||"none")].join(" | ");
        });
        var report=[
            "DBN V164 SOCKET IDENTITY DETAILS",
            "Channel: "+channelName(),
            "CURRENT SOCKET:",
            "Connected: "+!!(sock&&sock.connected),
            "Socket ID: "+String(sock&&sock.id||"none"),
            "Engine ID: "+String(engine&&engine.id||"none"),
            "Transport: "+String(engine&&engine.transport&&engine.transport.name||"none"),
            "",
            "LATEST V157 JOURNAL ENTRIES:",
            rows.length?rows.join("\n"):"No journal entries found",
            "Journal parse error: "+(error||"none"),
            "",
            "This report only reads the current socket and saved journal. No requests or storage writes."
        ].join("\n");
        window.prompt("DBN V164 SOCKET IDENTITY DETAILS — Ctrl+A, then Ctrl+C:",report);
    }

    function runV162DirectListenerComparison() {
        if (diagnosticRunning || applying) {
            alert("A shuffle operation is active. No V162 diagnostic was run.");
            return;
        }
        var sock = window.socket;
        if (!sock || !sock.connected || typeof sock.on !== "function" ||
            typeof sock.off !== "function" || typeof sock.onAny !== "function" ||
            typeof sock.onAnyOutgoing !== "function") {
            window.prompt("DBN V162 DIRECT LISTENER COMPARISON",
                "Socket connected: " + !!(sock && sock.connected) +
                "\nDirect on/off available: " + !!(sock && typeof sock.on === "function" && typeof sock.off === "function") +
                "\nIncoming onAny available: " + !!(sock && typeof sock.onAny === "function") +
                "\nOutgoing onAnyOutgoing available: " + !!(sock && typeof sock.onAnyOutgoing === "function") +
                "\nNo listeners attached; no requests sent; no playlist or checkpoint records changed.");
            return;
        }
        diagnosticRunning = true;
        var startedAt = Date.now(), beforeQueue = fullQueueOrder().map(String), beforeCurrent = String(currentUid());
        var directMoves = [], anyMoves = [], outgoingMoves = [];
        var directCount = 0, anyCount = 0, outgoingCount = 0, finished = false;
        var banner = document.getElementById("dbn-v162-direct-listener-banner");
        if (!banner) {
            banner = document.createElement("div");
            banner.id = "dbn-v162-direct-listener-banner";
            banner.style.cssText = "position:fixed;right:14px;bottom:14px;z-index:1000001;max-width:min(460px,calc(100vw - 28px));padding:11px 15px;border:2px solid #ff3333;border-radius:7px;background:#170606;color:#fff;box-shadow:0 0 16px rgba(255,0,0,.8);font:700 13px Arial,sans-serif;text-align:center;white-space:pre-line";
            document.body.appendChild(banner);
        }
        function payload(data) {
            if (!data || typeof data !== "object") return String(data);
            return "from=" + String(data.from) + ", after=" + String(data.after) +
                ", keys=" + Object.keys(data).slice(0,12).join(",");
        }
        function direct(data) {
            directCount++;
            if (directMoves.length < 10) directMoves.push("+"+(Date.now()-startedAt)+"ms "+payload(data));
        }
        function anyIncoming(name,data) {
            if (String(name) !== "moveVideo") return;
            anyCount++;
            if (anyMoves.length < 10) anyMoves.push("+"+(Date.now()-startedAt)+"ms "+payload(data));
        }
        function anyOutgoing(name,data) {
            if (String(name) !== "moveMedia") return;
            outgoingCount++;
            if (outgoingMoves.length < 10) outgoingMoves.push("+"+(Date.now()-startedAt)+"ms "+payload(data));
        }
        function cleanup() {
            try { sock.off("moveVideo",direct); } catch(e) {}
            try { sock.offAny(anyIncoming); } catch(e) {}
            try { sock.offAnyOutgoing(anyOutgoing); } catch(e) {}
        }
        function finish() {
            if (finished) return;
            finished = true;
            cleanup();
            var afterQueue = fullQueueOrder().map(String), afterCurrent = String(currentUid());
            var journalKey = C.undoPrefix + canonicalStorageChannelName() + ":v157-execution-journal";
            var journal = null, journalError = "";
            try {
                var raw = getStore(journalKey);
                journal = raw ? JSON.parse(raw) : null;
            } catch(e) { journalError = String(e && e.message || e); }
            var recent = journal && Array.isArray(journal.events) ? journal.events.slice(-8).map(function(e) {
                return [e.n,e.type,e.move||"",e.detail||"",e.socketConnected===true?"connected":e.socketConnected===false?"disconnected":"",e.socketId||""].join(" | ");
            }).join("\n") : "No V157 journal events found";
            var report = [
                "DBN V162 READ-ONLY DIRECT LISTENER COMPARISON",
                "Channel: "+channelName(),
                "Monitor duration: "+(Date.now()-startedAt)+" ms",
                "Socket connected at start/end: "+!!sock.connected+" / "+(window.socket===sock && !!sock.connected),
                "DIRECT sock.on('moveVideo') count: "+directCount,
                "INCOMING onAny moveVideo count: "+anyCount,
                "OUTGOING onAnyOutgoing moveMedia count: "+outgoingCount,
                "",
                "DIRECT LISTENER PAYLOADS:",
                directMoves.length?directMoves.join("\n"):"none observed",
                "",
                "onAny INCOMING PAYLOADS:",
                anyMoves.length?anyMoves.join("\n"):"none observed",
                "",
                "onAnyOutgoing PAYLOADS:",
                outgoingMoves.length?outgoingMoves.join("\n"):"none observed",
                "",
                "Queue entries before/after: "+beforeQueue.length+" / "+afterQueue.length,
                "Queue order changed: "+(beforeQueue.join("|")!==afterQueue.join("|")),
                "Current UID before/after: "+beforeCurrent+" / "+afterCurrent,
                "",
                "LATEST SAVED V157 JOURNAL EVENTS:",
                recent,
                "Journal parse error: "+(journalError||"none"),
                "",
                "Read-only: true; diagnostic socket requests: 0; listeners added: 3; listeners removed: 3; shuffle/checkpoint storage writes: 0."
            ].join("\n");
            diagnosticRunning = false;
            status("Direct listener comparison complete");
            var b=document.getElementById("dbn-v162-direct-listener-banner"); if(b)b.remove();
            window.prompt("DBN V162 DIRECT LISTENER COMPARISON — press Ctrl+A, then Ctrl+C:",report);
        }
        sock.on("moveVideo",direct);
        sock.onAny(anyIncoming);
        sock.onAnyOutgoing(anyOutgoing);
        banner.textContent = "V162 READ-ONLY LISTENER TEST ACTIVE — manually drag ONE upcoming video within 20 seconds";
        window.setTimeout(finish,20000);
    }

    function runV160SocketEventActivityDiagnostic() {
        if (diagnosticRunning) return;
        var sock = window.socket;
        if (!sock || !sock.connected || typeof sock.onAny !== "function" || typeof sock.onAnyOutgoing !== "function") {
            window.prompt("DBN V160 SOCKET EVENT ACTIVITY CHECK",
                "Socket connected: " + !!(sock && sock.connected) +
                "\nIncoming event monitor available: " + !!(sock && typeof sock.onAny === "function") +
                "\nOutgoing event monitor available: " + !!(sock && typeof sock.onAnyOutgoing === "function") +
                "\nNo listeners attached; no socket events sent; no playlist or checkpoint records changed.");
            return;
        }
        diagnosticRunning = true;
        var startedAt = Date.now();
        var beforeQueue = fullQueueOrder().map(String);
        var beforeCurrent = String(currentUid());
        var incoming = Object.create(null), outgoing = Object.create(null);
        var moveMedia = [], moveVideo = [];
        var banner = document.getElementById("dbn-v160-event-monitor-banner");
        if (!banner) {
            banner = document.createElement("div");
            banner.id = "dbn-v160-event-monitor-banner";
            banner.style.cssText = "position:fixed;right:14px;bottom:14px;z-index:1000001;max-width:min(460px,calc(100vw - 28px));padding:11px 15px;border:2px solid #ff3333;border-radius:7px;background:#170606;color:#fff;box-shadow:0 0 16px rgba(255,0,0,.8);font:700 13px Arial,sans-serif;text-align:center;white-space:pre-line";
            document.body.appendChild(banner);
        }
        function safeMovePayload(args) {
            var p = args && args[0];
            if (!p || typeof p !== "object") return "payload=" + String(p);
            return "from=" + String(p.from) + ", after=" + String(p.after) +
                ", keys=" + Object.keys(p).slice(0,12).join(",");
        }
        function onIncoming(eventName) {
            var name = String(eventName);
            incoming[name] = (incoming[name] || 0) + 1;
            if (name === "moveVideo" && moveVideo.length < 20) {
                moveVideo.push("+" + (Date.now()-startedAt) + "ms " + safeMovePayload(Array.prototype.slice.call(arguments,1)));
            }
        }
        function onOutgoing(eventName) {
            var name = String(eventName);
            outgoing[name] = (outgoing[name] || 0) + 1;
            if (name === "moveMedia" && moveMedia.length < 20) {
                moveMedia.push("+" + (Date.now()-startedAt) + "ms " + safeMovePayload(Array.prototype.slice.call(arguments,1)));
            }
        }
        try {
            sock.onAny(onIncoming);
            sock.onAnyOutgoing(onOutgoing);
        } catch (e) {
            try { if (typeof sock.offAny === "function") sock.offAny(onIncoming); } catch (_) {}
            try { if (typeof sock.offAnyOutgoing === "function") sock.offAnyOutgoing(onOutgoing); } catch (_) {}
            diagnosticRunning = false;
            window.prompt("DBN V160 SOCKET EVENT ACTIVITY CHECK FAILED", String(e && e.message || e));
            return;
        }
        status("READ-ONLY EVENT MONITOR ACTIVE • 20 seconds • manually drag one upcoming item now");
        banner.textContent = "DBN SOCKET EVENT MONITOR ACTIVE — 20 SECONDS\nYou may manually drag ONE upcoming item on this test channel.";
        hideModal();
        window.setTimeout(function () {
            try { if (typeof sock.offAny === "function") sock.offAny(onIncoming); } catch (e) {}
            try { if (typeof sock.offAnyOutgoing === "function") sock.offAnyOutgoing(onOutgoing); } catch (e) {}
            var afterQueue = fullQueueOrder().map(String);
            var afterCurrent = String(currentUid());
            function counts(obj) {
                var names = Object.keys(obj).sort();
                return names.length ? names.map(function(k){return k+"="+obj[k];}).join(", ") : "none observed";
            }
            var report = [
                "DBN V160 READ-ONLY SOCKET EVENT ACTIVITY DIAGNOSTIC",
                "Channel: " + channelName(),
                "Monitor duration: " + (Date.now()-startedAt) + " ms",
                "Socket connected at start: " + !!sock.connected,
                "Same socket at end: " + (window.socket === sock),
                "",
                "OUTGOING EVENT COUNTS: " + counts(outgoing),
                "INCOMING EVENT COUNTS: " + counts(incoming),
                "",
                "OUTGOING moveMedia payloads:",
                moveMedia.length ? moveMedia.map(function(x,i){return (i+1)+". "+x;}).join("\n") : "none observed",
                "",
                "INCOMING moveVideo payloads:",
                moveVideo.length ? moveVideo.map(function(x,i){return (i+1)+". "+x;}).join("\n") : "none observed",
                "",
                "Queue entries before/after: " + beforeQueue.length + " / " + afterQueue.length,
                "Queue order changed during monitor: " + (beforeQueue.join("|") !== afterQueue.join("|")),
                "Current UID before/after: " + beforeCurrent + " / " + afterCurrent,
                "Read-only diagnostic: true; socket events emitted by diagnostic: 0",
                "Listeners added: 2; listeners removed: 2",
                "No shuffle, checkpoint, or playlist storage records were changed by the diagnostic."
            ].join("\n");
            diagnosticRunning = false;
            status("Socket event activity check complete");
            var b = document.getElementById("dbn-v160-event-monitor-banner");
            if (b) b.remove();
            window.prompt("DBN V160 SOCKET EVENT ACTIVITY — press Ctrl+A, then Ctrl+C:", report);
        }, 20000);
    }

    function runV158SocketIdentityDiagnostic() {
        // Read-only: this diagnostic does not emit socket events, attach listeners,
        // wrap emit(), or modify playlist/checkpoint storage.
        var winSocket = window.socket;
        var globalSocket = null;
        var globalSocketError = "";
        try { globalSocket = socket; }
        catch (e) { globalSocketError = String(e && e.message || e); }
        var descriptor = null;
        try {
            var d = Object.getOwnPropertyDescriptor(window, "socket");
            descriptor = d ? {
                configurable: !!d.configurable,
                enumerable: !!d.enumerable,
                hasGetter: typeof d.get === "function",
                hasSetter: typeof d.set === "function",
                hasValue: Object.prototype.hasOwnProperty.call(d, "value")
            } : null;
        } catch (e) {}
        function socketInfo(label, s) {
            if (!s) return label + ": missing";
            var engine = s.io && s.io.engine;
            return [
                label + ": present",
                "connected=" + String(!!s.connected),
                "id=" + String(s.id || "none"),
                "emitType=" + typeof s.emit,
                "onType=" + typeof s.on,
                "emitFunction=" + String(s.emit),
                "engineId=" + String(engine && engine.id || "none"),
                "transport=" + String(engine && engine.transport && engine.transport.name || "none")
            ].join("; ");
        }
        var report = [
            "DBN V158 READ-ONLY SOCKET IDENTITY DIAGNOSTIC",
            "Channel: " + channelName(),
            "Page: " + String(location.href),
            "",
            "window.socket === global socket: " + String(winSocket === globalSocket),
            "window.socket === window['socket']: " + String(winSocket === window["socket"]),
            "Global socket lookup error: " + (globalSocketError || "none"),
            "window.socket type: " + typeof winSocket,
            "global socket type: " + typeof globalSocket,
            "",
            socketInfo("window.socket", winSocket),
            socketInfo("global socket", globalSocket),
            "",
            "window.socket property descriptor: " + JSON.stringify(descriptor),
            "Same emit function: " + String(!!winSocket && !!globalSocket && winSocket.emit === globalSocket.emit),
            "Same Socket.IO manager: " + String(!!winSocket && !!globalSocket && winSocket.io === globalSocket.io),
            "Same engine object: " + String(!!winSocket && !!globalSocket && winSocket.io && winSocket.io.engine === globalSocket.io.engine),
            "Current playing UID: " + String(currentUid()),
            "Browser queue entries: " + fullQueueOrder().length,
            "Playlist action queue present: " + String(!!window.PL_ACTION_QUEUE),
            "",
            "Read-only: true",
            "Socket events emitted: 0",
            "Socket listeners added: 0",
            "Socket methods modified: 0",
            "Playlist or checkpoint records changed: 0"
        ].join("\n");
        window.prompt("DBN V158 SOCKET IDENTITY — press Ctrl+A, then Ctrl+C:", report);
    }

    function runReadOnlySocketDiagnostic() {
        if (diagnosticRunning) return;
        var originalSocket = window.socket;
        if (!originalSocket || typeof originalSocket.on !== "function") {
            window.prompt("DBN V127 SOCKET MONITOR — SOCKET UNAVAILABLE",
                "Socket object exists: " + (!!originalSocket) +
                "\nSocket .on function: " + (!!(originalSocket && typeof originalSocket.on === "function")) +
                "\nNo monitoring listeners attached.\nRead-only: true; moveMedia requests sent: 0.");
            return;
        }

        diagnosticRunning = true;
        var beforeQueue = fullQueueOrder().slice();
        var beforeCurrent = currentUid();
        var events = [];
        var inboundCounts = Object.create(null);
        var outboundCounts = Object.create(null);
        var moveVideoEvents = [];
        var outboundMoveMedia = 0;
        var listenerCountBefore = null;
        var attachments = [];
        var monitoredSockets = [];
        var lastSeenSocket = originalSocket;
        var identityChanges = 0;
        var sampleTimer = null;

        function describeSocket(s) {
            if (!s) return "missing";
            var engine = s.io && s.io.engine;
            return "connected=" + !!s.connected +
                ", id=" + String(s.id || "unavailable") +
                ", engineId=" + String(engine && engine.id || "unavailable") +
                ", transport=" + String(engine && engine.transport && engine.transport.name || "unavailable");
        }
        function record(label, detail) {
            if (events.length >= 100) return;
            events.push("+" + (Date.now() - startedAt) + "ms " + label + (detail ? ": " + detail : ""));
        }
        var startedAt = Date.now();

        function attach(target, eventName, handler, label) {
            if (!target || typeof target.on !== "function") return;
            try {
                target.on(eventName, handler);
                attachments.push({target:target,eventName:eventName,handler:handler});
                record(label || eventName, "listener attached");
            } catch (e) {
                record("listener-attach-error " + (label || eventName), String(e && e.message || e));
            }
        }
        function attachSocket(s, label) {
            if (!s || typeof s.on !== "function" || monitoredSockets.indexOf(s) >= 0) return;
            monitoredSockets.push(s);
            var tag = label || "socket";
            ["connect","disconnect","connect_error","connect_timeout","reconnect","reconnect_attempt","reconnect_error","reconnect_failed","error"].forEach(function (eventName) {
                attach(s, eventName, function (value) {
                    var detail = "";
                    if (value !== undefined) {
                        if (value && typeof value === "object") {
                            detail = String(value.message || value.description || value.reason || "");
                            if (!detail) {
                                try { detail = JSON.stringify(value).slice(0,240); } catch (e) { detail = String(value); }
                            }
                        } else detail = String(value);
                    }
                    record(tag + " event " + eventName, detail);
                }, tag + " " + eventName);
            });
            if (typeof s.onAny === "function") {
                var onAny = function (eventName) {
                    var name = String(eventName);
                    inboundCounts[name] = (inboundCounts[name] || 0) + 1;
                    if (name === "moveVideo" && moveVideoEvents.length < 12) {
                        var data = arguments[1], item = {type:typeof data};
                        if (data && typeof data === "object") {
                            item.from = data.from; item.after = data.after;
                            item.keys = Object.keys(data).slice(0,20);
                        } else item.value = data;
                        try { item.raw = JSON.stringify(data).slice(0,500); } catch (e) { item.raw = "[unserializable payload]"; }
                        moveVideoEvents.push(item);
                    }
                };
                try { s.onAny(onAny); attachments.push({target:s,eventName:"__onAny",handler:onAny}); } catch (e) {}
            }
            if (typeof s.onAnyOutgoing === "function") {
                var onAnyOutgoing = function (eventName) {
                    var name = String(eventName);
                    outboundCounts[name] = (outboundCounts[name] || 0) + 1;
                    if (name === "moveMedia") outboundMoveMedia++;
                };
                try { s.onAnyOutgoing(onAnyOutgoing); attachments.push({target:s,eventName:"__onAnyOutgoing",handler:onAnyOutgoing}); } catch (e) {}
            }
            var manager = s.io;
            if (manager) {
                ["reconnect_attempt","reconnect","reconnect_error","reconnect_failed","error","ping","pong"].forEach(function (eventName) {
                    attach(manager, eventName, function (value) {
                        var detail = value === undefined ? "" : String(value && (value.message || value.description) || value);
                        record(tag + " manager " + eventName, detail);
                    }, tag + " manager " + eventName);
                });
                var engine = manager.engine;
                if (engine) {
                    ["close","error","upgrade","upgradeError","heartbeat"].forEach(function (eventName) {
                        attach(engine, eventName, function (value) {
                            var detail = value === undefined ? "" : String(value && (value.message || value.description || value.reason) || value);
                            record(tag + " engine " + eventName, detail);
                        }, tag + " engine " + eventName);
                    });
                }
            }
        }

        try {
            if (typeof originalSocket.listeners === "function") listenerCountBefore = originalSocket.listeners("moveVideo").length;
        } catch (e) {}
        record("monitor-start", "window.socket " + describeSocket(originalSocket));
        attachSocket(originalSocket, "initial socket");

        sampleTimer = window.setInterval(function () {
            var currentSocket = window.socket;
            if (currentSocket !== lastSeenSocket) {
                identityChanges++;
                record("window.socket identity changed",
                    "old {" + describeSocket(lastSeenSocket) + "} new {" + describeSocket(currentSocket) + "}");
                lastSeenSocket = currentSocket;
                if (currentSocket) attachSocket(currentSocket, "replacement socket " + identityChanges);
            }
        }, 250);

        status("READ-ONLY SOCKET MONITOR ACTIVE • 20 seconds • no queue requests will be sent");
        var monitorBanner = document.getElementById("dbn-v112-monitor-banner");
        if (!monitorBanner) {
            monitorBanner = document.createElement("div");
            monitorBanner.id = "dbn-v112-monitor-banner";
            monitorBanner.style.cssText = "position:fixed;right:14px;bottom:14px;z-index:1000001;max-width:min(440px,calc(100vw - 28px));padding:11px 15px;border:2px solid #ff3333;border-radius:7px;background:#170606;color:#fff;box-shadow:0 0 16px rgba(255,0,0,.8);font:700 13px Arial,sans-serif;text-align:center";
            document.body.appendChild(monitorBanner);
        }
        monitorBanner.textContent = "DBN READ-ONLY SOCKET MONITOR ACTIVE — 20 SECONDS\nNo shuffle requests are being sent.";
        hideModal();

        window.setTimeout(function () {
            if (sampleTimer !== null) window.clearInterval(sampleTimer);
            var finalSocket = window.socket;
            record("monitor-end", "window.socket " + describeSocket(finalSocket));
            attachments.forEach(function (item) {
                try {
                    if (item.eventName === "__onAny" && typeof item.target.offAny === "function") item.target.offAny(item.handler);
                    else if (item.eventName === "__onAnyOutgoing" && typeof item.target.offAnyOutgoing === "function") item.target.offAnyOutgoing(item.handler);
                    else if (typeof item.target.off === "function") item.target.off(item.eventName,item.handler);
                    else if (typeof item.target.removeListener === "function") item.target.removeListener(item.eventName,item.handler);
                } catch (e) {}
            });
            var afterQueue = fullQueueOrder().slice();
            var afterCurrent = currentUid();
            var inboundNames = Object.keys(inboundCounts).sort().map(function (name) { return name + "=" + inboundCounts[name]; });
            var outboundNames = Object.keys(outboundCounts).sort().map(function (name) { return name + "=" + outboundCounts[name]; });
            var listenerCountAfter = null;
            try {
                if (typeof originalSocket.listeners === "function") listenerCountAfter = originalSocket.listeners("moveVideo").length;
            } catch (e) {}
            var report = [
                "DBN V127 READ-ONLY SOCKET LIFECYCLE DIAGNOSTIC",
                "Channel: " + channelName(),
                "Monitor duration: " + (Date.now() - startedAt) + " ms",
                "Initial socket: " + describeSocket(originalSocket),
                "Final window.socket: " + describeSocket(finalSocket),
                "Window socket identity changes: " + identityChanges,
                "Same socket object at end: " + (finalSocket === originalSocket),
                "Socket objects monitored: " + monitoredSockets.length,
                "Socket onAny supported: " + monitoredSockets.some(function (s) { return typeof s.onAny === "function"; }),
                "Socket onAnyOutgoing supported: " + monitoredSockets.some(function (s) { return typeof s.onAnyOutgoing === "function"; }),
                "Existing moveVideo listeners before monitor: " + String(listenerCountBefore),
                "Original moveVideo listeners after cleanup: " + String(listenerCountAfter),
                "Incoming event names: " + (inboundNames.join(", ") || "none observed"),
                "Outgoing event names: " + (outboundNames.join(", ") || "none observed"),
                "moveMedia outgoing events observed: " + outboundMoveMedia,
                "moveVideo events received: " + moveVideoEvents.length,
                "moveVideo payload samples: " + (moveVideoEvents.length ? JSON.stringify(moveVideoEvents) : "none"),
                "Lifecycle and socket identity timeline:",
                events.length ? events.join("\n") : "No lifecycle events recorded.",
                "Current UID before/after: " + String(beforeCurrent) + " / " + String(afterCurrent),
                "Queue count before/after: " + beforeQueue.length + " / " + afterQueue.length,
                "Queue order unchanged during monitor: " + (beforeQueue.length === afterQueue.length && beforeQueue.every(function (uid,index) { return uid === afterQueue[index]; })),
                "Read-only: true; moveMedia requests sent: 0",
                "No queue changes were requested by this diagnostic."
            ].join("\n");
            diagnosticRunning = false;
            var activeBanner = document.getElementById("dbn-v112-monitor-banner");
            if (activeBanner) activeBanner.remove();
            status("READ-ONLY SOCKET MONITOR COMPLETE • no queue requests sent");
            updateUndoButton();
            window.prompt("DBN V127 SOCKET DIAGNOSTIC COMPLETE — press Ctrl+A, then Ctrl+C to copy:", report);
        }, 20000);
    }

    async function runReadOnlyMovePlanAudit() {
        if (diagnosticRunning) return;
        if (!plan || !Array.isArray(plan.order) || !Array.isArray(plan.source)) {
            alert("Generate a fresh V115 preview before running the audit. No queue changes were made.");
            return;
        }
        var sock = window.socket;
        if (!sock || !sock.connected || typeof sock.on !== "function" || typeof sock.emit !== "function") {
            alert("CyTube's main socket is not connected. No audit request was sent and no queue changes were made.");
            return;
        }
        diagnosticRunning = true;
        status("Read-only audit • checking full playlist with active video protected...");
        function removeListener(name, handler) {
            if (typeof sock.off === "function") sock.off(name, handler);
            else if (typeof sock.removeListener === "function") sock.removeListener(name, handler);
        }
        try {
            var serverPayload = await new Promise(function(resolve, reject) {
                var done = false, timer = null;
                function finish(error, data) {
                    if (done) return;
                    done = true;
                    if (timer) window.clearTimeout(timer);
                    removeListener("playlist", onPlaylist);
                    if (error) reject(error); else resolve(data);
                }
                function onPlaylist(data) { finish(null, data); }
                sock.on("playlist", onPlaylist);
                timer = window.setTimeout(function() {
                    finish(new Error("No authoritative server playlist response was received within 15 seconds."));
                }, 15000);
                try { markDbnPlaylistRequest(); sock.emit("requestPlaylist"); }
                catch (error) { finish(error); }
            });

            var entries = Array.isArray(serverPayload) ? serverPayload :
                (serverPayload && Array.isArray(serverPayload.playlist) ? serverPayload.playlist :
                (serverPayload && Array.isArray(serverPayload.queue) ? serverPayload.queue :
                (serverPayload && Array.isArray(serverPayload.items) ? serverPayload.items : null)));
            if (!entries) throw new Error("The server response did not contain a readable playlist array.");

            var serverOrder = entries.map(function(item) {
                return item && item.uid !== undefined && item.uid !== null ? String(item.uid) : null;
            }).filter(function(uid) { return uid !== null; });
            var liveOrder = fullQueueOrder().map(String);
            var sourceOrder = plan.source.map(function(item) { return String(item.uid); });
            var movableTarget = plan.order.map(function(item) { return String(item.uid); });
            var current = currentUid();
            var serverCurrentIndex = serverOrder.indexOf(String(current));
            var liveCurrentIndex = liveOrder.indexOf(String(current));
            if (serverCurrentIndex < 0 || liveCurrentIndex < 0) {
                throw new Error("The currently playing UID is missing from the server or browser playlist. The audit refused to make assumptions.");
            }
            if (plan.currentIndex !== liveCurrentIndex) {
                throw new Error("The currently playing video's playlist position changed since the preview. Generate a fresh preview.");
            }
            if (movableTarget.length !== liveOrder.length - 1) {
                throw new Error("The proposed shuffle does not contain exactly every non-current playlist entry.");
            }
            var fullTarget = movableTarget.slice();
            fullTarget.splice(liveCurrentIndex, 0, String(current));
            var moves = buildMovePlanProtectingCurrent(liveOrder, fullTarget, current);
            var serverSet = new Set(serverOrder);
            var liveSet = new Set(liveOrder);
            var targetSet = new Set(fullTarget);
            function duplicateCount(values) { return values.length - new Set(values).size; }
            function firstMismatch(a, b) {
                var limit = Math.min(a.length, b.length);
                for (var i = 0; i < limit; i++) if (a[i] !== b[i]) return i;
                return a.length === b.length ? -1 : limit;
            }
            function isValidMove(move) {
                var from = String(move.from), after = String(move.after);
                return Number.isSafeInteger(move.from) &&
                    (move.after === "append" || move.after === "prepend" || Number.isSafeInteger(move.after)) &&
                    serverSet.has(from) &&
                    (move.after === "append" || move.after === "prepend" || serverSet.has(after)) &&
                    from !== after && from !== String(current);
            }
            var invalidAll = moves.filter(function(move) { return !isValidMove(move); });
            var firstBatch = moves.slice(0, 10);
            var firstBatchDetails = firstBatch.map(function(move, index) {
                return {
                    request:index + 1,
                    from:move.from,
                    fromExistsOnServer:serverSet.has(String(move.from)),
                    fromIsCurrent: String(move.uid) === String(current),
                    after:move.after,
                    afterExistsOnServer:move.after === "prepend" || move.after === "append" || serverSet.has(String(move.after)),
                    afterIsCurrent:String(move.after) === String(current),
                    validTypes:Number.isSafeInteger(move.from) &&
                        (move.after === "append" || move.after === "prepend" || Number.isSafeInteger(move.after)),
                    fromDiffersFromAfter:String(move.from) !== String(move.after)
                };
            });
            var sourceMatchesNonCurrent = exactOrderMatches(
                sourceOrder, liveOrder.filter(function(uid) { return uid !== String(current); })
            );
            var serverMatchesLive = exactOrderMatches(serverOrder, liveOrder);
            var targetSetsMatch = liveSet.size === targetSet.size &&
                liveOrder.every(function(uid) { return targetSet.has(uid); }) &&
                fullTarget.length === liveOrder.length;
            var currentMoved = moves.some(function(move) { return String(move.uid) === String(current); });
            var finalCurrentIndex = fullTarget.indexOf(String(current));
            var report = [
                "DBN V115 READ-ONLY ALL-EXCEPT-CURRENT MOVE-PLAN AUDIT",
                "Channel: " + channelName(),
                "Current playing UID: " + String(current),
                "Current playing original playlist index: " + liveCurrentIndex,
                "Entries before current, now eligible for shuffle: " + liveCurrentIndex,
                "Entries after current, eligible for shuffle: " + (liveOrder.length - liveCurrentIndex - 1),
                "Current video excluded from shuffle: true",
                "Total playlist entries: " + liveOrder.length,
                "Authoritative server playlist entries: " + serverOrder.length,
                "Videos being classified and shuffled: " + sourceOrder.length,
                "Programs among all non-current entries: " + plan.programs.length,
                "Commercials among all non-current entries: " + plan.commercials.length,
                "Proposed movable entries: " + movableTarget.length,
                "Preview source matches every non-current live entry: " + sourceMatchesNonCurrent,
                "Server playlist exactly matches browser playlist: " + serverMatchesLive,
                "Server/browser first mismatch index: " + firstMismatch(serverOrder, liveOrder),
                "Server current UID index: " + serverCurrentIndex,
                "Current UID final target index: " + finalCurrentIndex,
                "Current video retains its original final playlist position: " + (finalCurrentIndex === liveCurrentIndex),
                "Current video ever used as a move source: " + currentMoved,
                "Target contains exactly all existing playlist UIDs: " + targetSetsMatch,
                "Duplicate UIDs in live/server/source/target: " +
                    [duplicateCount(liveOrder),duplicateCount(serverOrder),duplicateCount(sourceOrder),duplicateCount(fullTarget)].join(" / "),
                "Total planned move requests: " + moves.length,
                "First batch request count: " + firstBatch.length,
                "Invalid planned requests across entire plan: " + invalidAll.length,
                "First batch payload audit: " + JSON.stringify(firstBatchDetails),
                "First batch exact payloads: " + JSON.stringify(firstBatch.map(function(move) {
                    return {from:move.from,after:move.after};
                })),
                "First 12 proposed shuffled UIDs: " + movableTarget.slice(0,12).join(", "),
                "Invalid request samples: " + JSON.stringify(invalidAll.slice(0,10).map(function(move) {
                    return {from:move.from,after:move.after,uid:move.uid};
                })),
                "Read-only: true; moveMedia requests sent: 0",
                "No queue changes were made."
            ].join("\\n");
            status("All-except-current move-plan audit complete • current video protected • no moves sent");
            window.prompt("DBN V115 ALL-EXCEPT-CURRENT AUDIT COMPLETE — press Ctrl+A, then Ctrl+C to copy:", report);
        } catch (error) {
            window.prompt("DBN V115 MOVE-PLAN AUDIT BLOCKED — press Ctrl+A, then Ctrl+C to copy:",
                "DBN V115 READ-ONLY AUDIT BLOCKED\\nReason: " +
                String(error && error.message || error) +
                "\\nRead-only: true; moveMedia requests sent: 0\\nNo queue changes were made.");
        } finally {
            diagnosticRunning = false;
            updateUndoButton();
        }
    }



    function saveFreshTargetOnlyV173() {
        if (applying || diagnosticRunning || !plan) return;
        if (!allowed()) { alert("Administrator playlist-move permission is required. No target was saved and no moves were sent."); return; }
        if(plan.commercialSeconds!==dbn242CutoffSeconds()){alert("Commercial cutoff changed. Reopen Advanced Settings for a fresh preview. No moves sent.");return;}
        var snapshot;
        try { snapshot = upcomingSnapshot(); }
        catch (e) { alert("Could not verify the current live queue. No target was saved and no moves were sent. " + String(e.message || e)); return; }
        var current=String(snapshot.currentUid), liveAll=snapshot.all.map(function(x){return String(x.uid);});
        var liveShuffleable=snapshot.shuffleable.map(function(x){return String(x.uid);});
        var reviewedSource=plan.source.map(function(x){return String(x.uid);});
        if(current!==String(plan.currentUid)||snapshot.currentIndex!==plan.currentIndex||!exactOrderMatches(liveShuffleable,reviewedSource)){
            alert("The current video or live playlist changed after this preview. Close the preview, reopen DBN TV SHUFFLE, and generate a fresh preview. No saved target was changed and no moves were sent."); return;
        }
        var reviewedOrder=plan.order.map(function(x){return String(x.uid);});
        if(reviewedOrder.length!==liveShuffleable.length||new Set(reviewedOrder).size!==reviewedOrder.length||!reviewedOrder.every(function(uid){return liveShuffleable.indexOf(uid)!==-1;})){
            alert("The preview order failed the complete-entry and duplicate checks. No target was saved and no moves were sent."); return;
        }
        var storageChannelName=canonicalStorageChannelName();
        if(String(storageChannelName).toLowerCase()==="classic-tv"){
            alert("This target-rebuild action is restricted to the doodootest channel. Classic-TV was not accessed or changed."); return;
        }
        var checkpointKey=C.undoPrefix+storageChannelName+":v116-first-batch-checkpoint";
        var pendingKey=C.undoPrefix+storageChannelName+":v116-pending-target",checkpoint;
        try{checkpoint=JSON.parse(getStore(checkpointKey)||"null");}
        catch(e){alert("The original channel checkpoint could not be read. No target was saved and no moves were sent.");return;}
        if(!checkpoint||!Array.isArray(checkpoint.order)){
            alert("The original V116 checkpoint is missing or invalid. It will not be recreated or replaced. No target was saved and no moves were sent.");return;
        }
        var checkpointOrder=checkpoint.order.map(String),checkpointSet=new Set(checkpointOrder),liveSet=new Set(liveAll);
        if(checkpointOrder.length!==liveAll.length||checkpointSet.size!==checkpointOrder.length||liveSet.size!==liveAll.length||
            checkpointSet.size!==liveSet.size||!checkpointOrder.every(function(uid){return liveSet.has(uid);})||
            !liveAll.every(function(uid){return checkpointSet.has(uid);})){
            alert("The live queue does not contain exactly the entries in the original V116 checkpoint. No target was saved and no moves were sent.");return;
        }
        var fullTarget=reviewedOrder.slice(); fullTarget.splice(snapshot.currentIndex,0,current);
        if(fullTarget.length!==liveAll.length||new Set(fullTarget).size!==fullTarget.length||fullTarget[snapshot.currentIndex]!==current||
            fullTarget.filter(function(uid){return uid===current;}).length!==1||!fullTarget.every(function(uid){return liveSet.has(uid);})){
            alert("The rebuilt target failed the active-video position or complete-UID validation. No target was saved and no moves were sent.");return;
        }
        var previousPending=getStore(pendingKey),backupKey=pendingKey+":pre-v173-rebase-backup";
        if(previousPending&&!getStore(backupKey)&&!setStore(backupKey,previousPending)){
            alert("The previous pending target could not be backed up. No target was replaced and no moves were sent.");return;
        }
        var freshPending={targetOrder:fullTarget.slice(),currentUid:current,currentIndex:snapshot.currentIndex,checkpointKey:checkpointKey,
            purpose:"V116 resumable full-shuffle target",rebasedBy:"V173 safe target-only rebase",createdAt:new Date().toISOString(),
            sequenceAudit:{programs:plan.programs.length,commercials:plan.commercials.length,activeUid:current,activeIndex:snapshot.currentIndex,moveMediaRequestsSent:0}};
        freshPending.v181Identity={checkpointOrder:checkpoint.order.map(String),entries:snapshot.all.map(function(x){return [String(x.uid),dbn181Identity(x)];})};
        if(!setStore(pendingKey,JSON.stringify(freshPending))){
            alert("The new pending target could not be saved. The live playlist was not changed and no moves were sent.");return;
        }
        var verified;
        try{verified=JSON.parse(getStore(pendingKey)||"null");}catch(e){verified=null;}
        if(!verified||!Array.isArray(verified.targetOrder)||!exactOrderMatches(verified.targetOrder.map(String),fullTarget)||
            String(verified.currentUid)!==current||Number(verified.currentIndex)!==snapshot.currentIndex){
            if(previousPending!==null)setStore(pendingKey,previousPending);else removeStore(pendingKey);
            alert("The saved target failed its read-back verification. The previous pending target was restored. No moves were sent.");return;
        }
        status("Fresh target saved and verified • active UID "+current+" protected at index "+snapshot.currentIndex+" • zero moves sent");
        alert("V173 FRESH TARGET SAVED AND VERIFIED\n\nChannel: "+storageChannelName+"\nEntries: "+fullTarget.length+
            "\nCurrent playing UID: "+current+"\nCurrent UID target position: "+snapshot.currentIndex+
            "\nOriginal V116 checkpoint: preserved\nPrevious pending target backup: "+(previousPending?"preserved":"not needed")+
            "\nmoveMedia requests sent: 0\nLive playlist changes: none");
    }

    // V194: archive maintenance is explicit and limited to the current channel.
    function dbn190ArchiveRows(){
        var prefix=C.undoPrefix+canonicalStorageChannelName()+":v116-first-batch-checkpoint:v182-archive:";
        return Object.keys(dbn182Records()).filter(k=>k.startsWith(prefix)&&/^\d+$/.test(k.slice(prefix.length))).sort((a,b)=>Number(b.slice(prefix.length))-Number(a.slice(prefix.length))).map(k=>({key:k,value:localStorage.getItem(k)}));
    }
    function dbn190ArchiveWrite(key, value){
        try {
            if(localStorage.getItem(key)!==null)throw Error("Archive key already exists");
            localStorage.setItem(key,value);
            if(localStorage.getItem(key)!==value)throw Error("Archive read-back mismatch");
            return true;
        }catch(e){dbn184Show("V194 ARCHIVE WRITE FAILED\n"+e.name+": "+e.message+"\nNo active records replaced. No moves sent.\nOpen MANAGE CHECKPOINT STORAGE, export old archives and remove only verified backups.");return false;}
    }
    function dbn190Manage(){
        if(!allowed()||applying||diagnosticRunning||dbn181PreflightBusy)return;
        try{
            var rows=dbn190ArchiveRows(), total=0, dbn=0;
            for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i),v=localStorage.getItem(k)||"",n=2*(k.length+v.length);total+=n;if(k.startsWith(C.undoPrefix))dbn+=n;}
            var size=r=>2*(r.key.length+(r.value||"").length);
            var fmt=n=>(n/1024).toFixed(1)+" KiB";
            dbn184Show("V194 CHECKPOINT STORAGE\nChannel: "+canonicalStorageChannelName()+"\nEstimated localStorage usage: "+fmt(total)+"\nDBN shuffle records across channels: "+fmt(dbn)+"\nCurrent channel archives: "+rows.length+" ("+fmt(rows.reduce((a,r)=>a+size(r),0))+")\nEstimates use UTF-16 size, not browser quota measurements.\nActive checkpoints, pending targets and other channels are never deleted here.\nExport selected archives, verify the downloaded JSON, then explicitly authorize deletion.");
            var panel=document.getElementById("dbn-v184-report").firstElementChild;
            var choices=document.createElement("div");panel.appendChild(choices);
            var selected=new Set();var boxes=[];
            rows.forEach((r,i)=>{var label=document.createElement("label"),cb=document.createElement("input");cb.type="checkbox";cb.onchange=()=>{if(cb.checked)selected.add(r.key);else selected.delete(r.key);};boxes.push(cb);label.style.cssText="display:block;margin:6px 0";label.append(cb,document.createTextNode(new Date(Number(r.key.split(":").pop())).toLocaleString()+" — "+fmt(size(r))+(i<2?" (recent)":"")));choices.appendChild(label);});
            var exported=null;
            function button(t,f){var b=document.createElement("button");b.type="button";b.textContent=t;b.onclick=f;panel.appendChild(b);return b;}
            button(dbn196Enabled()?"AUTOMATIC STORAGE: ON — CLICK TO DISABLE":"AUTOMATIC STORAGE: OFF — CLICK TO ENABLE",()=>dbn196Toggle());
            button("NETWORK STORAGE DASHBOARD",()=>dbn196Dashboard());
            button("RESTORE ACTIVE CHECKPOINT (EMERGENCY)",()=>dbn196Restore());
            button("OFFLOAD ACTIVE CHECKPOINT TO INDEXEDDB",()=>dbn195Offload());
            button("MOVE ARCHIVES TO INDEXEDDB",()=>dbn194Archives('move'));
            button("VIEW INDEXEDDB ARCHIVES",()=>dbn194Archives('view'));
            button("EXPORT INDEXEDDB ARCHIVES",()=>dbn194Archives('export'));
            button("RESTORE INDEXEDDB ARCHIVES",()=>dbn194Archives('restore'));
            button("SELECT ALL EXCEPT NEWEST 2",()=>{boxes.forEach((b,i)=>{b.checked=i>=2;b.onchange();});});
            button("EXPORT SELECTED ARCHIVES",()=>{if(!allowed()||applying||diagnosticRunning||dbn181PreflightBusy)return;try{verified.checked=false;exported=null;var records={};rows.filter(r=>selected.has(r.key)).forEach(r=>{if(localStorage.getItem(r.key)!==r.value)throw Error("Archive changed; reopen manager");records[r.key]=r.value;});if(!Object.keys(records).length)throw Error("Select archives first");var blob=new Blob([JSON.stringify({channel:canonicalStorageChannelName(),exportedAt:new Date().toISOString(),records},null,2)],{type:"application/json"});var url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="DBN-archives-"+canonicalStorageChannelName().replace(/[^a-z0-9_-]/gi,"_")+"-"+Date.now()+".json";document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);exported=records;notice.textContent="Download requested. Open the JSON file and verify it before deleting.";}catch(e){notice.textContent=e.message;}});
            var label=document.createElement("label"),verified=document.createElement("input");verified.type="checkbox";label.style.display="block";label.append(verified,document.createTextNode(" I have opened and verified the downloaded archive backup."));panel.appendChild(label);
            var notice=document.createElement("p");panel.appendChild(notice);
            button("DELETE EXPORTED SELECTED ARCHIVES",()=>{if(!allowed()||applying||diagnosticRunning||dbn181PreflightBusy)return;try{if(!verified.checked||!exported||!selected.size)throw Error("Export and verify your backup first");var chosen=rows.filter(r=>selected.has(r.key));if(chosen.some(r=>!Object.prototype.hasOwnProperty.call(exported,r.key)||exported[r.key]!==r.value||localStorage.getItem(r.key)!==r.value))throw Error("Selection or archive changed; export again");chosen.forEach(r=>localStorage.removeItem(r.key));dbn190Manage();}catch(e){notice.textContent=e.message;}});
        }catch(e){dbn184Show("V194 STORAGE INSPECTION FAILED\n"+e.message);}
    }
    // V194: offload immutable historical archives only. Active records stay synchronous.
    function dbn194ArchivePrefix(){return C.undoPrefix+canonicalStorageChannelName()+":v116-first-batch-checkpoint:v182-archive:";}
    function dbn194ArchiveKey(k,prefix){return typeof k==='string'&&k.startsWith(prefix)&&/^\d+$/.test(k.slice(prefix.length));}
    function dbn194Open(){return new Promise((resolve,reject)=>{
        var req=indexedDB.open('DBN-checkpoint-archives',1), abandoned=false;
        req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('archives'))req.result.createObjectStore('archives');};
        req.onblocked=()=>{abandoned=true;reject(Error('IndexedDB blocked; close other database tabs'));};
        req.onerror=()=>reject(req.error||Error('IndexedDB open failed'));
        req.onsuccess=()=>{if(abandoned){req.result.close();return;} req.result.onversionchange=()=>req.result.close();resolve(req.result);};
    });}
    function dbn194List(db,prefix){return new Promise((resolve,reject)=>{
        var tx=db.transaction('archives','readonly'), out=Object.create(null);
        var req=tx.objectStore('archives').openCursor(IDBKeyRange.bound(prefix,prefix+'\uffff'));
        req.onsuccess=()=>{var c=req.result;if(c){if(dbn194ArchiveKey(c.key,prefix))out[c.key]=c.value;c.continue();}};
        tx.oncomplete=()=>resolve(out);tx.onabort=tx.onerror=()=>reject(tx.error||Error('Archive read failed'));
    });}
    function dbn194Commit(db,records){return new Promise((resolve,reject)=>{
        var tx=db.transaction('archives','readwrite'), store=tx.objectStore('archives'), problem;
        tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(problem||tx.error||Error('Archive write failed'));
        Object.keys(records).forEach(k=>{var req=store.get(k);req.onsuccess=()=>{
            if(req.result===undefined)store.add(records[k],k);
            else if(req.result!==records[k]){problem=Error('Archive conflict: '+k);tx.abort();}
        };});
    });}
    function dbn194Download(records,channel){
        var blob=new Blob([JSON.stringify({channel:channel,exportedAt:new Date().toISOString(),records:records},null,2)],{type:'application/json'});
        var url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='DBN-IndexedDB-archives-'+channel.replace(/[^a-z0-9_-]/gi,'_')+'-'+Date.now()+'.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);
    }
    async function dbn194Archives(action, automatic=false){
        if(!allowed()||applying||diagnosticRunning||dbn181PreflightBusy)return;
        diagnosticRunning=true;
        var db,removed=0,restored=0,channel=canonicalStorageChannelName(),prefix=dbn194ArchivePrefix();
        var activeBefore, records=Object.create(null);
        try{
            if(action==='move'&&!automatic&&!window.confirm('Offload historical archives for '+channel+' only? Active checkpoints and pending targets stay in LocalStorage. Close other tabs for this channel before proceeding. Keep your exported JSON backup.'))return;
            db=await dbn194Open();
            if(action==='move'){
                // Snapshot after open. Only historical archive keys qualify.
                dbn190ArchiveRows().forEach(r=>{if(dbn194ArchiveKey(r.key,prefix)&&typeof r.value==='string')records[r.key]=r.value;});
                activeBefore=JSON.stringify(Object.entries(dbn182Records()).filter(([k])=>!dbn194ArchiveKey(k,prefix)).sort());
                await dbn194Commit(db,records);
                var saved=await dbn194List(db,prefix),keys=Object.keys(records);
                if(keys.some(k=>saved[k]!==records[k]))throw Error('IndexedDB read-back mismatch; no source removals attempted');
                if(!allowed()||canonicalStorageChannelName()!==channel)throw Error('Channel or permissions changed');
                if(keys.some(k=>localStorage.getItem(k)!==records[k]))throw Error('Source archive changed; no source removals attempted');
                if(JSON.stringify(Object.entries(dbn182Records()).filter(([k])=>!dbn194ArchiveKey(k,prefix)).sort())!==activeBefore)throw Error('Active checkpoint changed; no source removals attempted');
                // No awaits between source verification and removal. Copy survives interruption.
                keys.forEach(k=>{if(localStorage.getItem(k)===records[k]){localStorage.removeItem(k);removed++;}});
                var unchanged=JSON.stringify(Object.entries(dbn182Records()).filter(([k])=>!dbn194ArchiveKey(k,prefix)).sort())===activeBefore;
                return dbn196StorageResult(automatic,'V194 ARCHIVE MIGRATION VERIFIED\nChannel: '+channel+'\nArchives copied or already identical: '+keys.length+'\nRead-back exact: true\nLocalStorage archives removed: '+removed+'\nEstimated bytes freed: '+keys.filter(k=>localStorage.getItem(k)===null).reduce((n,k)=>n+2*(k.length+records[k].length),0)+'\nIndexedDB archives available: '+Object.keys(saved).length+'\nActive checkpoint records unchanged: '+unchanged+'\nPlaylist moves sent: 0\nActive storage remains LocalStorage.');
            }else{
                records=await dbn194List(db,prefix);
                if(!allowed()||canonicalStorageChannelName()!==channel)throw Error('Channel or permissions changed');
                var keys=Object.keys(records).sort();
                if(action==='export'){if(!keys.length)throw Error('No migrated archives');dbn194Download(records,channel);}
                if(action==='restore'){
                    if(!window.confirm('Restore '+keys.length+' historical archives to LocalStorage? Existing active records will not be changed. IndexedDB copies will remain. Storage quota may prevent complete restoration.'))return;
                    if(keys.some(k=>localStorage.getItem(k)!==null&&localStorage.getItem(k)!==records[k]))throw Error('LocalStorage archive conflict; no restoration attempted');
                    keys.forEach(k=>{if(localStorage.getItem(k)===null){localStorage.setItem(k,records[k]);if(localStorage.getItem(k)!==records[k])throw Error('Restore read-back mismatch');restored++;}});
                }
                dbn184Show('V194 INDEXEDDB ARCHIVES\nChannel: '+channel+'\nArchives available: '+keys.length+'\nRestored to LocalStorage: '+restored+'\n'+(action==='export'?'JSON download requested; open and verify it.\n':'')+'IndexedDB copies retained.\nPlaylist moves sent: 0\n'+keys.map(k=>new Date(Number(k.split(':').pop())).toLocaleString()+' — '+(2*(k.length+records[k].length)/1024).toFixed(1)+' KiB').join('\n'));
            }
        }catch(e){return dbn196StorageResult(automatic,'V194 ARCHIVE OPERATION STOPPED\n'+String(e.message||e)+'\nLocalStorage archives removed: '+removed+'\nArchives restored: '+restored+'\nNo IndexedDB copies intentionally deleted.\nPlaylist moves sent: 0\nReopen archive manager before retrying.');}
        finally{if(db)db.close();diagnosticRunning=false;}
    }
    // Stage one: non-destructive, verified IndexedDB snapshot. LocalStorage remains authoritative.
    async function dbn192Backup(){
        if(!allowed()||applying||diagnosticRunning||dbn181PreflightBusy)return;
        diagnosticRunning=true;
        var db;
        try{
            var records=dbn182Records(), keys=Object.keys(records).sort();
            if(!keys.length)throw Error("No checkpoint records for this channel");
            var channel=canonicalStorageChannelName();
            db=await new Promise(function(resolve,reject){
                var req=indexedDB.open("DBN-checkpoint-backups",1);
                req.onupgradeneeded=function(){if(!req.result.objectStoreNames.contains("snapshots"))req.result.createObjectStore("snapshots");};
                req.onsuccess=function(){resolve(req.result);};req.onerror=function(){reject(req.error);};req.onblocked=function(){reject(Error("IndexedDB upgrade blocked"));};
            });
            var id=channel+":"+Date.now()+":"+Math.random().toString(36).slice(2);
            var payload=JSON.stringify({channel:channel,createdAt:new Date().toISOString(),records:records});
            await new Promise(function(resolve,reject){var tx=db.transaction("snapshots","readwrite");tx.oncomplete=resolve;tx.onabort=tx.onerror=function(){reject(tx.error||Error("Backup transaction failed"));};tx.objectStore("snapshots").add(payload,id);});
            var saved=await new Promise(function(resolve,reject){var tx=db.transaction("snapshots","readonly"),req=tx.objectStore("snapshots").get(id);req.onsuccess=function(){resolve(req.result);};req.onerror=function(){reject(req.error);};});
            if(saved!==payload)throw Error("IndexedDB read-back mismatch");
            var changed=keys.some(function(k){return localStorage.getItem(k)!==records[k];})||Object.keys(dbn182Records()).length!==keys.length;
            dbn184Show("V194 INDEXEDDB BACKUP VERIFIED\nChannel: "+channel+"\nRecords copied: "+keys.length+"\nSnapshot ID: "+id+"\nRead-back exact: true\nSource changed during backup: "+changed+"\nLocalStorage records deleted: 0\nPlaylist moves sent: 0\nBackup only; active storage not migrated. Keep your exported JSON backup.");
        }catch(e){dbn184Show("V194 INDEXEDDB BACKUP FAILED\n"+String(e.message||e)+"\nNo localStorage records deleted. No playlist moves sent.");}
        finally{if(db)db.close();diagnosticRunning=false;}
    }

    // V195 staged active storage: immutable IDB snapshot + persistent marker.
    // LocalStorage remains authoritative during runs. No asynchronous writes in move loop.
    function dbn195Keys(){var p=C.undoPrefix+canonicalStorageChannelName()+":v116-";return [p+"first-batch-checkpoint",p+"pending-target"];}
    function dbn195IsPairKey(k){return dbn195Keys().includes(k);}
    function dbn195MarkerKey(){return C.undoPrefix+canonicalStorageChannelName()+":v195-active-offload";}
    function dbn195Marker(){return localStorage.getItem(dbn195MarkerKey());}
    function dbn195Open(){return new Promise((resolve,reject)=>{
        var req=indexedDB.open('DBN-active-checkpoints-v195',1),abandoned=false;
        req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('snapshots'))req.result.createObjectStore('snapshots');};
        req.onblocked=()=>{abandoned=true;reject(Error('IndexedDB blocked; close other tabs'));};
        req.onerror=()=>reject(req.error||Error('IndexedDB open failed'));
        req.onsuccess=()=>{if(abandoned){req.result.close();return;}req.result.onversionchange=()=>req.result.close();resolve(req.result);};
    });}
    function dbn195IO(db,id,payload){return new Promise((resolve,reject)=>{
        var writing=payload!==undefined,tx=db.transaction('snapshots',writing?'readwrite':'readonly'),store=tx.objectStore('snapshots');
        var req=writing?store.add(payload,id):store.get(id),value;
        req.onsuccess=()=>{value=req.result;};
        tx.oncomplete=()=>resolve(value);tx.onabort=tx.onerror=()=>reject(tx.error||Error('Active snapshot transaction failed'));
    });}
    function dbn195Validate(records,keys){
        if(!records||Object.keys(records).length!==2||keys.some(k=>typeof records[k]!=='string'))throw Error('Both active records are required');
        var c=JSON.parse(records[keys[0]]),p=JSON.parse(records[keys[1]]);
        if(!c||!p||!Array.isArray(c.order)||!Array.isArray(p.targetOrder)||!c.order.length||p.checkpointKey!==keys[0])throw Error('Invalid checkpoint / target pair');
        var a=c.order.map(String),b=p.targetOrder.map(String),set=new Set(a);
        if(a.length!==b.length||set.size!==a.length||new Set(b).size!==b.length||!b.every(x=>set.has(x)))throw Error('Checkpoint and target UID inventories differ');
    }
    async function dbn195Offload(automatic=false){
        if(!allowed()||applying||diagnosticRunning||dbn181PreflightBusy)return;
        if(!automatic&&!window.confirm('Offload idle active checkpoint and pending target for this channel only? Close ALL other tabs for this channel first, and keep your exported JSON. Reopening DBN TV SHUFFLE restores both records. Restore before downgrading.'))return;
        diagnosticRunning=true;var db,removed=0;
        try{
            if(dbn195Marker())throw Error('Already offloaded. Reopen DBN TV SHUFFLE to restore.');
            var channel=canonicalStorageChannelName(),keys=dbn195Keys(),markerKey=dbn195MarkerKey(),records={};
            keys.forEach(k=>records[k]=localStorage.getItem(k));dbn195Validate(records,keys);
            var id=channel+':'+Date.now()+':'+Math.random().toString(36).slice(2),payload=JSON.stringify({channel,records});
            db=await dbn195Open();await dbn195IO(db,id,payload);
            if(await dbn195IO(db,id)!==payload)throw Error('IndexedDB read-back mismatch');
            if(!allowed()||canonicalStorageChannelName()!==channel||localStorage.getItem(markerKey)!==null||keys.some(k=>localStorage.getItem(k)!==records[k]))throw Error('Source changed; no removals attempted');
            // Marker is durable before any removal. Interrupted offloads are recoverable.
            localStorage.setItem(markerKey,id);
            if(localStorage.getItem(markerKey)!==id)throw Error('Marker read-back failed');
            keys.forEach(k=>{if(localStorage.getItem(k)!==records[k])throw Error('Source changed during removal');localStorage.removeItem(k);if(localStorage.getItem(k)!==null)throw Error('Removal failed');removed++;});
            plan=null;hideModal();
            return dbn196StorageResult(automatic,'V195 ACTIVE CHECKPOINT OFFLOAD VERIFIED\nChannel: '+channel+'\nRecords copied: 2\nRead-back exact: true\nLocalStorage active records removed: '+removed+'\nEstimated bytes freed: '+(keys.reduce((n,k)=>n+2*(k.length+records[k].length),0)-2*(markerKey.length+id.length))+'\nRecovery marker saved: true\nPlaylist moves sent: 0\nClose/reopen channel, then open DBN TV SHUFFLE to restore automatically.');
        }catch(e){plan=null;hideModal();return dbn196StorageResult(automatic,'V195 ACTIVE OFFLOAD STOPPED\n'+String(e.message||e)+'\nLocalStorage records removed: '+removed+'\nIndexedDB snapshots retained. Reopen DBN TV SHUFFLE to recover if a marker exists. No playlist moves sent.');}
        finally{if(db)db.close();diagnosticRunning=false;}
    }
    async function dbn195Hydrate(){
        if(!allowed()||applying||diagnosticRunning||dbn181PreflightBusy)throw Error('Restore unavailable while another operation is running');
        diagnosticRunning=true;var db;
        try{
            var channel=canonicalStorageChannelName(),keys=dbn195Keys(),markerKey=dbn195MarkerKey(),id=localStorage.getItem(markerKey);
            if(!id)return;
            db=await dbn195Open();var raw=await dbn195IO(db,id);
            if(typeof raw!=='string')throw Error('IndexedDB snapshot missing; keep exported backup.');
            var data=JSON.parse(raw);if(data.channel!==channel)throw Error('Snapshot channel mismatch');
            dbn195Validate(data.records,keys);
            if(!allowed()||canonicalStorageChannelName()!==channel||localStorage.getItem(markerKey)!==id)throw Error('Recovery marker changed');
            // Conflicts are never overwritten; partial restoration is safe and retryable.
            if(keys.some(k=>localStorage.getItem(k)!==null&&localStorage.getItem(k)!==data.records[k]))throw Error('Active record conflict; no overwrite attempted.');
            keys.forEach(k=>{if(localStorage.getItem(k)===null)localStorage.setItem(k,data.records[k]);if(localStorage.getItem(k)!==data.records[k])throw Error('Restore read-back mismatch');});
            if(keys.some(k=>localStorage.getItem(k)!==data.records[k])||localStorage.getItem(markerKey)!==id)throw Error('Restore verification failed');
            localStorage.removeItem(markerKey);
            if(localStorage.getItem(markerKey)!==null)throw Error('Recovery marker could not be cleared');
        }finally{if(db)db.close();diagnosticRunning=false;}
    }

    // V197: opt-in per channel; no global deletion or automatic retries.
    function dbn196Key(){return C.undoPrefix+canonicalStorageChannelName()+':v196-auto-storage';}
    function dbn196Enabled(){try{return localStorage.getItem(dbn196Key())==='on';}catch(e){return false;}}
    function dbn196StorageResult(automatic,text){if(!automatic)dbn184Show(text);return text;}
    function dbn196Toggle(){
        if(!allowed()||applying||diagnosticRunning||dbn181PreflightBusy)return;
        try{
            if(dbn196Enabled())localStorage.removeItem(dbn196Key());
            else{
                if(!window.confirm('Enable automatic archive migration and active checkpoint offloading AFTER successful full shuffles for this channel only? Keep exported JSON backups. Use only ONE tab for this channel, and restore before downgrading. Failed runs are not offloaded.'))return;
                localStorage.setItem(dbn196Key(),'on');
                if(!dbn196Enabled())throw Error('Preference verification failed');
            }
            dbn190Manage();
        }catch(e){dbn184Show('V197 STORAGE PREFERENCE FAILED\n'+e.message);}
    }
    async function dbn196AfterSuccess(){
        if(!allowed()||!dbn196Enabled()||applying||diagnosticRunning||dbn181PreflightBusy)return;
        var channel=canonicalStorageChannelName(), original=dbn184Last, lines=[];
        try{
            // Verify completion was durably saved, not merely reported on screen.
            var keys=dbn195Keys(), records={};keys.forEach(k=>records[k]=localStorage.getItem(k));
            dbn195Validate(records,keys);
            if(JSON.parse(records[keys[1]]).completed!==true)throw Error('Completed checkpoint was not durably saved');
            if(!navigator.locks||typeof navigator.locks.request!=='function')throw Error('Web Locks unavailable; use manual storage controls');
            await navigator.locks.request('DBN-v196-storage:'+channel,{ifAvailable:true},async lock=>{
                if(!lock)throw Error('Another automatic storage operation is running');
                if(!allowed()||!dbn196Enabled()||canonicalStorageChannelName()!==channel||applying||diagnosticRunning||dbn181PreflightBusy)throw Error('Channel or operation state changed');
                if(keys.some(k=>localStorage.getItem(k)!==records[k]))throw Error('Active records changed before cleanup');
                var archive=await dbn194Archives('move',true);lines.push(archive||'Archive migration skipped');
                if(!archive||!archive.startsWith('V194 ARCHIVE MIGRATION VERIFIED')||!archive.includes('Active checkpoint records unchanged: true'))throw Error('Archive migration not verified; active offload skipped');
                if(!allowed()||!dbn196Enabled()||canonicalStorageChannelName()!==channel||keys.some(k=>localStorage.getItem(k)!==records[k]))throw Error('Active records changed or automatic management disabled');
                var active=await dbn195Offload(true);lines.push(active||'Active offload skipped');
                if(!active||!active.startsWith('V195 ACTIVE CHECKPOINT OFFLOAD VERIFIED'))throw Error('Active offload not verified');
            });
        }catch(e){lines.push('V201 AUTOMATIC STORAGE STOPPED: '+String(e.message||e));}
        if(canonicalStorageChannelName()===channel&&allowed()&&original){
            dbn184Last=original+'\n\nV201 AUTOMATIC STORAGE\n'+lines.join('\n\n');
            if(!setStore(dbn184ReportKey(),dbn184Last))dbn184Last+='\nWARNING: report storage failed; copy this report.';
            dbn184Show(dbn184Last);
        }
    }
    async function dbn196Restore(){
        if(!allowed()||applying||diagnosticRunning||dbn181PreflightBusy)return;
        try{if(!dbn195Marker()){dbn184Show('No active offload marker. Active records remain in LocalStorage.');return;}
            await dbn195Hydrate();dbn184Show('V197 ACTIVE RESTORATION VERIFIED\nPlaylist moves sent: 0');
        }catch(e){dbn184Show('V197 RESTORE STOPPED\n'+e.message+'\nKeep your backup and retry after resolving the error.');}
    }
    async function dbn196Dashboard(){
        if(!allowed()||applying||diagnosticRunning||dbn181PreflightBusy)return;
        diagnosticRunning=true;var db;
        try{
            var rows=new Map(), total=0, dbn=0;
            function row(ch){if(!rows.has(ch))rows.set(ch,{local:0,archives:0,idb:0,offloaded:false,auto:false});return rows.get(ch);}
            for(var i=0;i<localStorage.length;i++){
                var k=localStorage.key(i),v=localStorage.getItem(k)||'',n=2*(k.length+v.length);total+=n;
                if(!k.startsWith(C.undoPrefix))continue;dbn+=n;
                var name=k.slice(C.undoPrefix.length).split(':')[0];if(!name)continue;
                var r=row(name);r.local+=n;
                if(k.endsWith(':v195-active-offload'))r.offloaded=true;
                if(k.endsWith(':v196-auto-storage'))r.auto=v==='on';
            }
            db=await dbn194Open();
            await new Promise((resolve,reject)=>{var tx=db.transaction('archives','readonly'),req=tx.objectStore('archives').openCursor();req.onsuccess=()=>{var c=req.result;if(c){var k=String(c.key),name=k.slice(C.undoPrefix.length).split(':')[0];if(k.startsWith(C.undoPrefix)&&name&&typeof c.value==='string'){var r=row(name);r.archives++;r.idb+=2*(k.length+c.value.length);}c.continue();}};tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error||Error('Dashboard archive read failed'));});
            var quota='Unavailable';try{if(navigator.storage&&navigator.storage.estimate){var e=await navigator.storage.estimate();quota='Origin-wide estimate: '+e.usage+' / '+e.quota+' bytes (not LocalStorage quota)';}}catch(e){}
            if(!allowed())return;
            var fmt=n=>(n/1024).toFixed(1)+' KiB';
            dbn184Show('V201 NETWORK STORAGE DASHBOARD\nChannels with observed records: '+rows.size+'\nLocalStorage estimated total: '+fmt(total)+'\nDBN LocalStorage: '+fmt(dbn)+'\n'+quota+'\nLocalStorage quota is not directly measurable; writes remain verified.\nIndexedDB archive sizes only; active snapshots and backup database not included.\nPlaylist moves sent: 0\n\n'+Array.from(rows.entries()).sort((a,b)=>b[1].local-a[1].local).map(([ch,r])=>ch+' | Local: '+fmt(r.local)+' | IDB archives: '+r.archives+' ('+fmt(r.idb)+') | Active offloaded: '+r.offloaded+' | Auto: '+r.auto).join('\n'));
        }catch(e){dbn184Show('V197 DASHBOARD FAILED\n'+e.message);}finally{if(db)db.close();diagnosticRunning=false;}
    }

    function dbn182Records(){
        if(dbn195Marker()) throw Error("Active checkpoint is offloaded. Reopen DBN TV SHUFFLE to restore it first.");
        var prefix=C.undoPrefix+canonicalStorageChannelName()+":v116-", records={};
        for(var i=0;i<localStorage.length;i++){var key=localStorage.key(i);if(key && key.indexOf(prefix)===0)records[key]=localStorage.getItem(key);}
        return records;
    }
    function dbn182Export(){
        if(!allowed()||applying||diagnosticRunning||dbn181PreflightBusy)return;
        try{var blob=new Blob([JSON.stringify({channel:canonicalStorageChannelName(),exportedAt:new Date().toISOString(),records:dbn182Records()},null,2)],{type:"application/json"});
            var url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="DBN-checkpoint-"+canonicalStorageChannelName().replace(/[^a-z0-9_-]/gi,"_")+".json";document.body.appendChild(a);a.click();a.remove();setTimeout(function(){URL.revokeObjectURL(url);},10000);
        }catch(e){alert("Export failed: "+e.message);}
    }
    function dbn182Status(){
        if(!allowed()||applying||diagnosticRunning||dbn181PreflightBusy)return;
        try{var prefix=C.undoPrefix+canonicalStorageChannelName()+":v116-", records=dbn182Records();
            var c=JSON.parse(records[prefix+"first-batch-checkpoint"]||"null"),p=JSON.parse(records[prefix+"pending-target"]||"null"),live=fullQueueOrder().map(String);
            var u=new Set(live),co=c&&Array.isArray(c.order)?c.order.map(String):[],po=p&&Array.isArray(p.targetOrder)?p.targetOrder.map(String):[];
            var matches=function(order){return order.length===live.length&&new Set(order).size===live.length&&u.size===live.length&&order.every(function(uid){return u.has(uid);});};
            alert("V182 CHECKPOINT STATUS (browser only)\nChannel: "+canonicalStorageChannelName()+"\nLive entries: "+live.length+"\nCheckpoint entries: "+co.length+"\nTarget entries: "+po.length+"\nUID sets match: "+(matches(co)&&matches(po))+"\nMedia manifest present: "+!!(p&&p.v181Identity)+"\nArchived records: "+Object.keys(records).filter(function(k){return k.includes(":v182-archive:");}).length+"\nResume independently verifies the server queue. No changes made.");
        }catch(e){alert("Checkpoint status unavailable: "+e.message);}
    }
    // V198: only the explicit main-button handler can authorize prompt-free fresh + run.
    var dbn198Intent = {};
    var dbn198Busy = false;
    // V205.1: detect demonstrably stale inventory, never infer it from UID changes.
    // Malformed/orphaned pairs and unchanged unfinished shuffles still require manual recovery.
    function dbn2051FreshState(oldCheckpoint, oldPending, snapshot) {
        if (oldCheckpoint === null && oldPending === null) return null;
        var keys = dbn195Keys(), records = {};
        records[keys[0]] = oldCheckpoint; records[keys[1]] = oldPending;
        dbn195Validate(records,keys);
        var c=JSON.parse(oldCheckpoint), p=JSON.parse(oldPending);
        if (c.channel && c.channel!==canonicalStorageChannelName())
            throw Error("Saved checkpoint belongs to a different channel.");
        if (p.completed === true) return null;
        var live=snapshot.all, uids=live.map(x=>String(x.uid));
        if (!live.length || new Set(uids).size!==live.length || !uids.includes(String(snapshot.currentUid)))
            throw Error("Invalid live playlist; no checkpoint was replaced.");
        var liveKeys=live.map(x=>dbn185Key(dbn181Identity(x)));
        if (liveKeys.some(k=>!k)) throw Error("Live media identities are incomplete. Use Advanced Settings.");
        if (c.order.length!==live.length)
            return "Saved playlist: "+c.order.length+" entries. Current playlist: "+live.length+" entries.";
        // The count can stay the same when a video is removed and another added.
        // Only a complete, valid saved media manifest can establish that difference.
        var manifest=p.v181Identity, oldKeys=null;
        if (manifest && Array.isArray(manifest.checkpointOrder) &&
            exactOrderMatches(c.order.map(String),manifest.checkpointOrder.map(String)) &&
            Array.isArray(manifest.entries) && manifest.entries.length===c.order.length) {
            var saved=new Map(), valid=true;
            manifest.entries.forEach(pair=>{
                if (!Array.isArray(pair)||pair.length!==2||saved.has(String(pair[0]))||!dbn185Key(pair[1])) valid=false;
                else saved.set(String(pair[0]),dbn185Key(pair[1]));
            });
            if (valid && c.order.every(uid=>saved.has(String(uid))))
                oldKeys=c.order.map(uid=>saved.get(String(uid)));
        }
        if (oldKeys) {
            var counts=new Map();
            oldKeys.forEach(k=>counts.set(k,(counts.get(k)||0)+1));
            liveKeys.forEach(k=>counts.set(k,(counts.get(k)||0)-1));
            var missing=0,extra=0;
            counts.forEach(n=>{if(n>0)missing+=n;else extra-=n;});
            if (missing||extra) return "Playlist media inventory changed: "+missing+" saved occurrences missing, "+extra+" new occurrences.";
        }
        throw Error("An unfinished or unverified saved shuffle exists, with no confirmed inventory change. Open DBN TV SHUFFLE — ADVANCED SETTINGS and use RESUME SAVED SHUFFLE or INSPECT / RECOVER MISSING VIDEOS. No checkpoint was replaced.");
    }
    function dbn2051SnapshotSignature(snapshot) {
        return JSON.stringify([String(snapshot.currentUid),snapshot.all.map(x=>[String(x.uid),dbn181Identity(x)])]);
    }
    function dbn198CheckFreshPair(oldCheckpoint, oldPending, snapshot, approval) {
        if (!approval || approval.channel!==canonicalStorageChannelName() ||
            approval.checkpoint!==oldCheckpoint || approval.pending!==oldPending)
            throw Error("Saved checkpoint changed after inspection. No records replaced; click Shuffle Playlist Now again.");
        var reason=dbn2051FreshState(oldCheckpoint,oldPending,snapshot);
        if (reason!==approval.reason || (reason!==null &&
            approval.signature!==dbn2051SnapshotSignature(snapshot)))
            throw Error("Playlist changed after inspection. No records replaced; click Shuffle Playlist Now again.");
    }
    async function dbn198OneClick() {
        if (dbn198Busy || applying || diagnosticRunning || dbn181PreflightBusy) return;
        if (!allowed()) { alert("Administrator playlist-move permission is required."); return; }
        var button = document.getElementById("dbn-one-click-shuffle-v198"), channel = canonicalStorageChannelName();
        dbn198Busy = true;
        if (button) { button.disabled = true; button.textContent = "SHUFFLE IN PROGRESS…"; }
        try {
            if (!navigator.locks || typeof navigator.locks.request !== "function")
                throw Error("One-click locking unavailable. Use Advanced Settings instead.");
            await navigator.locks.request("DBN-v198-one-click:"+channel,{ifAvailable:true},async function(lock){
                if (!lock) throw Error("Another one-click shuffle is running for this channel.");
                if (!allowed() || applying || diagnosticRunning || dbn181PreflightBusy || canonicalStorageChannelName()!==channel)
                    throw Error("Channel or operation state changed.");
                if (!window.socket || !window.socket.connected) throw Error("CyTube is not connected.");
                if (String(channel).toLowerCase()==="classic-tv") throw Error("Historical Classic-TV checkpoint is protected. Use Advanced Settings.");
                if (dbn195Marker()) await dbn195Hydrate();
                if (!allowed() || applying || diagnosticRunning || dbn181PreflightBusy || canonicalStorageChannelName()!==channel)
                    throw Error("Channel or operation state changed after restoration.");
                var keys=dbn195Keys(), oldCheckpoint=localStorage.getItem(keys[0]), oldPending=localStorage.getItem(keys[1]);
                var snapshot=upcomingSnapshot();
                if (!snapshot.upcoming.length) throw Error("There are no upcoming videos to shuffle.");
                var reason=dbn2051FreshState(oldCheckpoint,oldPending,snapshot);
                var approval={channel:channel,checkpoint:oldCheckpoint,pending:oldPending,reason:reason,
                    signature:reason===null?null:dbn2051SnapshotSignature(snapshot)};
                if (reason!==null && !window.confirm("SAVED SHUFFLE IS OUTDATED — "+channel+"\n\n"+reason+
                    "\n\nThe previous shuffle was not verified complete. Archive its checkpoint and target, abandon that unfinished target, and start a fresh shuffle of the current playlist?"+
                    "\n\nNo videos will be added or deleted. The server queue will be independently verified before moves. Cancel keeps the old saved target.")) return;
                if (!allowed() || !window.socket || !window.socket.connected ||
                    applying || diagnosticRunning || dbn181PreflightBusy || canonicalStorageChannelName()!==channel ||
                    dbn195Marker() || localStorage.getItem(keys[0])!==oldCheckpoint || localStorage.getItem(keys[1])!==oldPending)
                    throw Error("Channel, connection or saved records changed after inspection. No checkpoint was replaced.");
                plan=makePlan(snapshot);
                renderPlan(plan);
                showModal();
                status("One-click shuffle • saving and verifying fresh target");
                await startReviewedPlanFromCheckpoint(true,dbn198Intent,approval);
            });
        } catch(e) { alert("ONE-CLICK SHUFFLE STOPPED: "+String(e.message||e)); }
        finally {
            dbn198Busy=false;
            if(button){button.disabled=false;button.textContent="SHUFFLE PLAYLIST NOW";}
        }
    }
    function startReviewedPlanFromCheckpoint(fresh, intent, approval) {
        if(dbn195Marker()){alert("Restore offloaded checkpoint by reopening DBN TV SHUFFLE first.");return;}
        fresh = fresh === true;
        if ((dbn198Busy && intent!==dbn198Intent) || dbn181PreflightBusy || applying || diagnosticRunning || !plan) return;
        if (!allowed()) {
            alert("Administrator playlist-move permission is required. No changes were made.");
            return;
        }
        if(plan.commercialSeconds!==dbn242CutoffSeconds()){alert("Commercial cutoff changed. Reopen Advanced Settings for a fresh preview. No moves sent.");return;}
        var snapshot;
        try { snapshot = upcomingSnapshot(); }
        catch (e) { alert("Could not verify the live playlist: " + String(e.message || e)); return; }

        var current = String(snapshot.currentUid);
        var liveShuffleable = snapshot.shuffleable.map(function (item) { return String(item.uid); });
        var reviewedSource = plan.source.map(function (item) { return String(item.uid); });
        if (current !== String(plan.currentUid) ||
            snapshot.currentIndex !== plan.currentIndex ||
            !exactOrderMatches(liveShuffleable, reviewedSource)) {
            alert("The live queue or currently playing video changed after this preview. No target was saved and no moves were sent. Close the preview and generate a fresh one.");
            return;
        }

        var reviewedOrder = plan.order.map(function (item) { return String(item.uid); });
        if (reviewedOrder.length !== liveShuffleable.length ||
            new Set(reviewedOrder).size !== reviewedOrder.length ||
            !reviewedOrder.every(function (uid) { return liveShuffleable.indexOf(uid) !== -1; })) {
            alert("The reviewed order failed the complete-entry and duplicate checks. No target was saved and no moves were sent.");
            return;
        }

        var storageChannelName = canonicalStorageChannelName();
        var snapshotKey = C.undoPrefix + storageChannelName + ":v116-first-batch-checkpoint";
        var pendingKey = C.undoPrefix + storageChannelName + ":v116-pending-target";
        var checkpoint, oldCheckpoint = getStore(snapshotKey), oldPending = getStore(pendingKey);
        try { checkpoint = JSON.parse(oldCheckpoint || "null"); }
        catch (e) { if (!fresh) { alert("Saved checkpoint unreadable. Use START FRESH SHUFFLE to archive it explicitly."); return; } }
        if (fresh || !checkpoint) {
            if (String(storageChannelName).toLowerCase() === "classic-tv") {
                alert("Historical Classic-TV checkpoint is protected; fresh replacement is disabled."); return;
            }
            if (!fresh && oldPending !== null) { alert("Orphaned saved target exists. Use START FRESH SHUFFLE."); return; }
            var baselineOrder = snapshot.all.map(function(x){return String(x.uid);});
            if (!baselineOrder.length || new Set(baselineOrder).size !== baselineOrder.length || !baselineOrder.includes(current)) {
                alert("Invalid live queue; no changes made."); return;
            }
            checkpoint = {order:baselineOrder, currentUid:current, channel:storageChannelName,
                createdAt:new Date().toISOString(), purpose:"V182 channel-local pre-shuffle checkpoint"};
        }
        if (!checkpoint) return;
        if (!Array.isArray(checkpoint.order) ||
            checkpoint.order.length !== snapshot.all.length ||
            new Set(checkpoint.order.map(String)).size !== checkpoint.order.length) {
            alert("This channel's saved checkpoint is missing, malformed, or has the wrong number of entries. It was not replaced. No changes were made.");
            return;
        }

        var fullTarget = reviewedOrder.slice();
        fullTarget.splice(snapshot.currentIndex, 0, current);
        var checkpointSet = new Set(checkpoint.order.map(String));
        if (fullTarget.length !== checkpoint.order.length ||
            new Set(fullTarget).size !== fullTarget.length ||
            !fullTarget.every(function (uid) { return checkpointSet.has(uid); }) ||
            checkpointSet.size !== fullTarget.length) {
            alert("The reviewed order does not contain exactly the original checkpoint entries. No target was saved and no moves were sent.");
            return;
        }

        var adjacentCommercials = 0;
        for (var i = 1; i < plan.order.length; i++) {
            if (plan.order[i - 1].kind === "commercial" && plan.order[i].kind === "commercial") adjacentCommercials++;
        }
        var gapCount = Math.max(0, plan.programs.length - 1);
        if (plan.commercials.length <= gapCount && adjacentCommercials !== 0) {
            alert("The reviewed order failed the no-adjacent-commercials rule even though enough program gaps exist. No target was saved and no moves were sent.");
            return;
        }

        if (intent===dbn198Intent) {
            try {
                if (localStorage.getItem(snapshotKey)!==oldCheckpoint || localStorage.getItem(pendingKey)!==oldPending)
                    throw Error("Saved records changed or could not be read.");
                dbn198CheckFreshPair(oldCheckpoint,oldPending,snapshot,approval);
            } catch(e) { alert(e.message); return; }
        }
        if (fresh && intent!==dbn198Intent && !window.confirm("START FRESH SHUFFLE — " + storageChannelName + "\n\nArchive the previous checkpoint and target, then save a new reviewed target for " + snapshot.all.length + " entries? No playlist moves will be sent. Use RESUME SAVED SHUFFLE afterwards.")) return;
        if (!fresh && oldCheckpoint !== null && oldPending !== null) {
            if (!setStore(pendingKey + ":pre-v136-backup", oldPending)) { alert("Could not preserve previous target. No moves sent."); return; }
        }
        var pending = {
            targetOrder: fullTarget,
            currentUid: current,
            checkpointKey: snapshotKey,
            purpose: "V137 reviewed program-commercial alternating target",
            createdAt: new Date().toISOString(),
            sequenceAudit: {
                programs: plan.programs.length,
                commercials: plan.commercials.length,
                availableProgramGaps: gapCount,
                adjacentCommercialPairs: adjacentCommercials,
                programOnlyGaps: Math.max(0, gapCount - Math.min(gapCount, plan.commercials.length))
            }
        };
        pending.v181Identity={checkpointOrder:checkpoint.order.map(String),entries:snapshot.all.map(function(x){return [String(x.uid),dbn181Identity(x)];})};
        var nextCheckpoint = JSON.stringify(checkpoint), nextPending = JSON.stringify(pending);
        if (fresh && (oldCheckpoint !== null || oldPending !== null)) {
            // Store only previous records; replacement records are already saved separately.
            var archiveKey = snapshotKey + ":v182-archive:" + Date.now();
            var archive = JSON.stringify({channel:storageChannelName, archivedAt:new Date().toISOString(), checkpoint:oldCheckpoint, pending:oldPending,
                reason:intent===dbn198Intent && approval && approval.reason!==null ? "V205.1 confirmed stale unfinished target: "+approval.reason : undefined});
            if (!dbn190ArchiveWrite(archiveKey,archive)) return;
        }
        if ((fresh || oldCheckpoint === null) && (!setStore(snapshotKey,nextCheckpoint) || getStore(snapshotKey)!==nextCheckpoint) ||
            !setStore(pendingKey,nextPending) || getStore(pendingKey)!==nextPending) {
            if(oldCheckpoint===null)removeStore(snapshotKey);else setStore(snapshotKey,oldCheckpoint);
            if(oldPending===null)removeStore(pendingKey);else setStore(pendingKey,oldPending);
            alert("Save failed. Previous records restoration attempted; no moves sent. Check checkpoint status before resuming.");return;
        }
        if(fresh && intent===dbn198Intent){status("Fresh target saved • verifying server before moving");return runFullShuffleFromCheckpoint(dbn198Intent);}
        if(fresh){status("Fresh checkpoint and target saved • no moves sent");alert("V182 FRESH TARGET SAVED\nChannel: "+storageChannelName+"\nEntries: "+snapshot.all.length+"\nPrevious records archived. No moves sent.\nClick RESUME SAVED SHUFFLE to verify server and begin.");return;}
        runFullShuffleFromCheckpoint();
    }

    async function runV165TenMoveControlledTest() {
        if (applying || diagnosticRunning) return;
        if (!window.confirm("V165 TEN-MOVE CONTROLLED TEST\n\nThis sends exactly 10 moveMedia requests in one batch from the saved shuffle target, verifies all 10 server confirmations and the complete resulting queue order, then stops. No second batch will be sent. The original recovery checkpoint remains saved.\n\nThe 10 moves may change the upcoming playlist order. Run this test on doodootest only?")) return;
        v165TenMoveTestMode = true;
        runFullShuffleFromCheckpoint();
    }

    async function runV167OneMovePlaybackTrace() {
        if (applying || diagnosticRunning) return;
        if (!window.confirm("V167 ONE-MOVE PLAYBACK TRACE\n\nThis sends EXACTLY ONE moveMedia request from the saved shuffle target. It records PL_CURRENT plus incoming setCurrent and changeMedia events before, during, and after the server confirmation, then stops. No second move will be sent. The one move may change the upcoming playlist order. The original recovery checkpoint remains saved. Run on doodootest only?")) return;
        v127OneMoveMode = true;
        runFullShuffleFromCheckpoint();
    }

    async function runV127OneMoveSocketDiagnostic() {
        if (applying || diagnosticRunning) return;
        if (!window.confirm("V127 ONE-MOVE SOCKET DIAGNOSTIC\n\nThis sends EXACTLY ONE moveMedia request from the saved shuffle target, then stops. The single move may change the live playlist by one position. The original V116 checkpoint remains saved. No second move will be sent.\n\nRun this one-move test?")) return;
        v127OneMoveMode = true;
        runFullShuffleFromCheckpoint();
    }

    // V181: exact media identity, never infer old UIDs from their numeric values.
    function dbn181Identity(item) {
        var m=item.media||{};
        if(m.type==null||m.id==null||String(m.type)===""||String(m.id)==="") return null;
        return JSON.stringify([String(m.type),String(m.id),String(item.title),item.duration]);
    }
    // V186: exact provider/type and media ID; title and duration are metadata.
    function dbn185Parts(value) {
        try { var a=JSON.parse(value); return Array.isArray(a)&&a.length===4&&typeof a[0]==="string"&&typeof a[1]==="string"&&a[0]&&a[1]?a:null; } catch(e){return null;}
    }
    function dbn185Key(value) { var a=dbn185Parts(value); return a?JSON.stringify(a.slice(0,2)):null; }
    function dbn185Same(a,b) { var k=dbn185Key(a); return k!==null&&k===dbn185Key(b); }
    function dbn185Compare(saved, actual) {
        var a=dbn185Parts(saved),b=dbn185Parts(actual);
        if(!a||!b)return {invalid:true};
        return {type:a[0]!==b[0],id:a[1]!==b[1],title:a[2]!==b[2],duration:a[3]!==b[3]};
    }
    function dbn181Remap(saved, entries, target) {
        if(!Array.isArray(saved)||saved.length!==entries.length||target.length!==entries.length) throw new Error("Identity manifest length mismatch.");
        var old=new Map(), fresh=new Map(), duplicates=new Set();
        saved.forEach(function(pair){
            if(!Array.isArray(pair)||pair.length!==2||typeof pair[1]!=="string"||old.has(String(pair[0]))) throw new Error("Invalid saved media identity manifest.");
            var key=dbn185Key(pair[1]); if(!key)throw new Error("Invalid saved media identity."); old.set(String(pair[0]),key);
        });
        entries.forEach(function(pair){
            var key=dbn185Key(pair[1]); if(!key) throw new Error("Live video has no stable media identity.");
            if(fresh.has(key)) duplicates.add(key);
            fresh.set(key,String(pair[0]));
        });
        // Identical copies cannot be individually attributed after UID reassignment.
        if(duplicates.size) throw new Error("Ambiguous duplicate media identities: "+duplicates.size+". No automatic remapping was attempted.");
        var mapped=target.map(function(uid){var key=old.get(String(uid));if(!key||!fresh.has(key))throw new Error("Saved media identity missing from live queue.");return fresh.get(key);});
        if(new Set(mapped).size!==entries.length)throw new Error("Media identity mapping is not one-to-one.");
        return mapped;
    }
    // V197: duplicate occurrences are equivalent only when the complete saved target
    // media sequence matches the live sequence, with duplicate metadata also matching.
    // Never guess an occurrence assignment when the sequence differs.
    function dbn186MapRemoval(saved, live, checkpoint, target) {
        var oldByUid=new Map(), oldByKey=new Map(), newByKey=new Map(), newUids=new Set(), oldFull=new Map(), newFull=new Map();
        function insert(map,key,uid){if(!key)throw Error("Invalid stable media identity.");if(!map.has(key))map.set(key,[]);map.get(key).push(uid);}
        saved.forEach(function(pair){var uid=String(pair[0]),key=dbn185Key(pair[1]);if(oldByUid.has(uid))throw Error("Duplicate saved UID.");oldByUid.set(uid,key);oldFull.set(uid,pair[1]);insert(oldByKey,key,uid);});
        live.forEach(function(pair){var uid=String(pair[0]),key=dbn185Key(pair[1]);if(newUids.has(uid))throw Error("Duplicate live UID.");newUids.add(uid);newFull.set(uid,pair[1]);insert(newByKey,key,uid);if(!oldByKey.has(key))throw Error("Unexpected live media: "+key);});
        function validate(order){if(order.length!==oldByUid.size||new Set(order).size!==order.length||!order.every(x=>oldByUid.has(x)))throw Error("Saved order is not a complete permutation of the manifest.");}
        validate(checkpoint);validate(target);
        var duplicates=Array.from(oldByKey.entries()).filter(([key,uids])=>uids.length>1||(newByKey.get(key)||[]).length>1);
        var mapping=new Map(), method="Unique provider/media IDs";
        if(duplicates.length){
            if(saved.length!==live.length||Array.from(oldByKey.entries()).some(([key,uids])=>uids.length!==(newByKey.get(key)||[]).length))throw Error("Duplicate occurrence counts differ; no safe duplicate remapping available.");
            var liveOrder=live.map(pair=>String(pair[0]));
            if(!target.every((uid,i)=>oldByUid.get(uid)===dbn185Key(newFull.get(liveOrder[i]))))throw Error("Duplicate media present but complete saved target media order differs from live order; no occurrence assignment guessed.");
            var duplicateKeys=new Set(duplicates.map(x=>x[0]));
            if(!target.every((uid,i)=>!duplicateKeys.has(oldByUid.get(uid))||oldFull.get(uid)===newFull.get(liveOrder[i])))throw Error("Duplicate occurrence metadata differs; no occurrence assignment guessed.");
            target.forEach((uid,i)=>mapping.set(uid,liveOrder[i]));
            method="Exact complete target media sequence; duplicate occurrences paired by verified target position (not historical instance identity)";
        }else{
            oldByKey.forEach((uids,key)=>{if(newByKey.has(key))mapping.set(uids[0],newByKey.get(key)[0]);});
        }
        function mapOrder(order){var result=order.filter(x=>mapping.has(x)).map(x=>mapping.get(x));if(result.length!==live.length||new Set(result).size!==live.length)throw Error("Mapping is not one-to-one.");return result;}
        return {checkpoint:mapOrder(checkpoint),target:mapOrder(target),missing:checkpoint.filter(x=>!mapping.has(x)),changed:checkpoint.filter(x=>mapping.has(x)&&mapping.get(x)!==x).length,duplicateGroups:duplicates.length,duplicateOccurrences:duplicates.reduce((n,x)=>n+x[1].length,0),method:method};
    }
    // V184: channel-local durable reporting and explicit removal-only recovery.
    var dbn184Last=null;
    function dbn184ReportKey(){return C.undoPrefix+canonicalStorageChannelName()+":v184-last-report";}
    function dbn184Show(text){
        var old=document.getElementById("dbn-v184-report");if(old)old.remove();
        var wrap=document.createElement("div");wrap.id="dbn-v184-report";
        wrap.style.cssText="position:fixed;inset:0;z-index:2147483646;background:#000c;display:flex;align-items:center;justify-content:center;padding:16px";
        var panel=document.createElement("div");panel.style.cssText="background:#180909;color:white;border:2px solid #d33;border-radius:9px;padding:16px;width:680px;max-width:95%;max-height:90vh;overflow:auto";
        var title=document.createElement("h3");title.textContent="DBN V201 SHUFFLE REPORT";
        var area=document.createElement("textarea");area.readOnly=true;area.value=text;area.style.cssText="width:100%;height:45vh;background:#080808;color:white;font:13px monospace;box-sizing:border-box";
        var copy=document.createElement("button");copy.textContent="SELECT REPORT (Ctrl+C)";copy.onclick=function(){area.focus();area.select();};
        var close=document.createElement("button");close.textContent="CLOSE";close.onclick=function(){wrap.remove();};
        panel.append(title,area,copy,close);wrap.appendChild(panel);document.body.appendChild(wrap);
    }
    function dbn184Publish(text,show){
        dbn184Last=new Date().toISOString()+"\n"+text;
        if(!setStore(dbn184ReportKey(),dbn184Last))dbn184Last+="\nWARNING: browser storage write failed; copy this report before closing the tab.";
        if(show!==false)dbn184Show(dbn184Last);
    }
    function dbn184View(){if(allowed())dbn184Show(dbn184Last||getStore(dbn184ReportKey())||"No V184 report saved for this channel. Older reports cannot be reconstructed.");}
    async function dbn184Reconcile(){
        if(!allowed()||applying||diagnosticRunning||dbn181PreflightBusy)return;
        diagnosticRunning=true;
        try{
            var name=canonicalStorageChannelName(), ck=C.undoPrefix+name+":v116-first-batch-checkpoint", pk=C.undoPrefix+name+":v116-pending-target";
            var rawC=getStore(ck),rawP=getStore(pk),c=JSON.parse(rawC||"null"),p=JSON.parse(rawP||"null");
            if(!c||!p||p.checkpointKey!==ck||!Array.isArray(c.order)||!Array.isArray(p.targetOrder)||!p.v181Identity||!Array.isArray(p.v181Identity.entries)||!Array.isArray(p.v181Identity.checkpointOrder))throw Error("Missing or invalid identity manifest; no safe reconciliation available.");
            var co=c.order.map(String),to=p.targetOrder.map(String),cs=new Set(co),ts=new Set(to),m=new Map(p.v181Identity.entries.map(function(x){return [String(x[0]),x[1]];}));
            if(cs.size!==co.length||ts.size!==to.length||co.length!==to.length||!to.every(x=>cs.has(x))||!exactOrderMatches(co,p.v181Identity.checkpointOrder)||m.size!==co.length||p.v181Identity.entries.length!==co.length||!co.every(x=>m.has(x)&&m.get(x)!=null))throw Error("Saved records disagree or identities are incomplete.");
            var sock=window.socket, sid=String(sock&&sock.id),eid=String(sock&&sock.io&&sock.io.engine&&sock.io.engine.id);
            function stable(){return allowed()&&window.socket===sock&&sock.connected&&String(sock.id)===sid&&String(sock.io&&sock.io.engine&&sock.io.engine.id)===eid;}
            if(!stable())throw Error("Socket unavailable.");
            status("V184 read-only recovery • waiting for server playlist cooldown");
            await waitForDbnPlaylistRequestCooldown();if(!stable())throw Error("Socket changed.");
            var payload=await new Promise(function(resolve,reject){var timer;function finish(err,data){clearTimeout(timer);if(sock.off)sock.off("playlist",on);else sock.removeListener("playlist",on);if(err)reject(err);else resolve(data);}function on(data){finish(null,data);}sock.on("playlist",on);timer=setTimeout(()=>finish(Error("Server playlist timed out")),15000);try{markDbnPlaylistRequest();sock.emit("requestPlaylist");}catch(e){finish(e);}});
            var entries=Array.isArray(payload)?payload:payload&&(payload.playlist||payload.queue||payload.items);
            if(!Array.isArray(entries)||!stable())throw Error("Invalid server response or socket changed.");
            var browser=queueEntries(), live=browser.map(x=>String(x.uid)),ls=new Set(live), active=String(currentUid());
            if(!live.length||ls.size!==live.length||!ls.has(active)||!exactOrderMatches(entries.map(x=>String(x.uid)),live))throw Error("Server/browser queue mismatch.");
            var missing=co.filter(x=>!ls.has(x)),extra=live.filter(x=>!cs.has(x));
            var counts={invalid:0,type:0,id:0,title:0,duration:0}, examples=[];
            var changed=browser.filter(function(x){
                var saved=m.get(String(x.uid)), actual=dbn181Identity(x), d=dbn185Compare(saved,actual);
                Object.keys(counts).forEach(k=>{if(d[k])counts[k]++;});
                if(Object.keys(d).some(k=>d[k])&&examples.length<8)examples.push("UID "+x.uid+" fields: "+Object.keys(d).filter(k=>d[k]).join(", ")+"\n  Saved: "+saved+"\n  Live: "+actual);
                return !dbn185Same(saved,actual);
            });
            // Independently compare the provider and ID in the authoritative payload.
            var serverIdentityMismatch=entries.filter(function(x,i){return !dbn185Same(dbn181Identity({media:x.media||{}}),dbn181Identity(browser[i]));}).length;
            var savedKeys=new Map(),liveKeys=new Map();
            function tally(map,k){map.set(k,(map.get(k)||0)+1);}
            co.forEach(uid=>tally(savedKeys,dbn185Key(m.get(uid))));
            browser.forEach(x=>tally(liveKeys,dbn185Key(dbn181Identity(x))));
            var missingMedia=0,extraMedia=0;
            savedKeys.forEach((n,k)=>{missingMedia+=Math.max(0,n-(liveKeys.get(k)||0));});
            liveKeys.forEach((n,k)=>{extraMedia+=Math.max(0,n-(savedKeys.get(k)||0));});
            var lines=["V197 UID REMAPPING RECOVERY PREVIEW","Channel: "+name,"Saved entries: "+co.length,"Live entries: "+live.length,"UID identity mismatches: "+changed.length,"Server/browser media mismatches: "+serverIdentityMismatch,"Media inventory missing / extra: "+missingMedia+" / "+extraMedia,"No playlist moves sent."];
            if(serverIdentityMismatch||extraMedia||counts.invalid||name.toLowerCase()==="classic-tv"){dbn184Show(lines.concat("Recovery blocked: invalid identities, unexpected media, server mismatch or protected channel.").join("\n"));return;}
            var mapped;
            try{mapped=dbn186MapRemoval(p.v181Identity.entries,browser.map(x=>[String(x.uid),dbn181Identity(x)]),co,to);}catch(e){dbn184Show(lines.concat("Recovery blocked: "+e.message).join("\n"));return;}
            var activeIndex=live.indexOf(active), protectedTarget=mapped.target.filter(x=>x!==active);protectedTarget.splice(activeIndex,0,active);
            var moves=buildMovePlanProtectingCurrent(live,protectedTarget,active);
            if(mapped.duplicateGroups && (!exactOrderMatches(live,protectedTarget)||moves.length)){dbn184Show(lines.concat("Recovery blocked: duplicate mapping would require playlist moves.").join("\n"));return;}
            lines.push("Duplicate media groups: "+mapped.duplicateGroups,"Duplicate occurrences: "+mapped.duplicateOccurrences,"Mapping method: "+mapped.method,"Remapped surviving UIDs: "+mapped.changed,"Missing saved media: "+mapped.missing.map(x=>x+": "+m.get(x)).join("\n"),"Live order matches mapped target before active protection: "+exactOrderMatches(live,mapped.target),"Live order matches protected target: "+exactOrderMatches(live,protectedTarget),"Remaining optimized moves: "+moves.length,"Active UID protected: "+active,"Approval saves records only; RESUME performs independent verification and moves.");
            dbn184Show(lines.join("\n"));
            var panel=document.getElementById("dbn-v184-report").firstElementChild;
            var approve=document.createElement("button");approve.textContent="APPROVE REMAPPED CHECKPOINT (NO MOVES)";panel.appendChild(approve);
            var snapshotIdentities=new Map(browser.map(x=>[String(x.uid),dbn181Identity(x)]));
            approve.onclick=function(){
                if(applying||diagnosticRunning||dbn181PreflightBusy)return;
                try{
                    var now=queueEntries();if(!stable()||String(currentUid())!==active||!exactOrderMatches(now.map(x=>String(x.uid)),live)||!now.every(x=>dbn185Same(snapshotIdentities.get(String(x.uid)),dbn181Identity(x)))||getStore(ck)!==rawC||getStore(pk)!==rawP)throw Error("Queue, playback, socket or storage changed after preview; inspect again.");
                    var nc=Object.assign({},c,{order:mapped.checkpoint,currentUid:active,currentIndex:mapped.checkpoint.indexOf(active),purpose:"V197 identity-remapped checkpoint",reconciledAt:new Date().toISOString()});
                    var np=Object.assign({},p,{targetOrder:protectedTarget,currentUid:active,currentIndex:activeIndex,completed:false,updatedAt:new Date().toISOString(),v181Identity:{checkpointOrder:nc.order,entries:now.map(x=>[String(x.uid),dbn181Identity(x)])}});delete np.completedAt;
                    var ak=ck+":v182-archive:"+Date.now(), a=JSON.stringify({channel:name,checkpoint:rawC,pending:rawP,reason:"V197 UID remapping"});
                    if(!dbn190ArchiveWrite(ak,a))return;
                    var ncj=JSON.stringify(nc),npj=JSON.stringify(np);
                    if(!setStore(ck,ncj)||getStore(ck)!==ncj||!setStore(pk,npj)||getStore(pk)!==npj){setStore(ck,rawC);setStore(pk,rawP);throw Error("Save failed; restoration attempted. Original archive retained.");}
                    dbn184Show(lines.concat("Original records archived. Remapped checkpoint and target saved. Use RESUME SAVED SHUFFLE. No moves sent.").join("\n"));
                }catch(e){dbn184Show("V197 RECOVERY BLOCKED\n"+String(e.message||e)+"\nNo playlist moves sent.");}
            };

        }catch(e){dbn184Show("V184 RECOVERY BLOCKED\n"+String(e.message||e)+"\nNo playlist moves sent.");}finally{diagnosticRunning=false;status("Recovery inspection finished");}
    }
    var dbn181PreflightBusy=false;
    async function runFullShuffleFromCheckpoint(intent){
        if((dbn198Busy&&intent!==dbn198Intent)||dbn181PreflightBusy||applying||diagnosticRunning)return;
        dbn181PreflightBusy=true;
        var control=dbn228NewControl(canonicalStorageChannelName(),v127OneMoveMode||v165TenMoveTestMode);
        dbn228Run=control;dbn228RenderControls();
        var completed=false;
        try {completed=await dbn181RunFullShuffle(intent,control);} finally {
            dbn181PreflightBusy=false;v127OneMoveMode=false;v165TenMoveTestMode=false;
            dbn228Run=null;dbn228RenderControls();
        }
        if(completed===true && dbn196Enabled()) await dbn196AfterSuccess();
    }
    async function dbn181RunFullShuffle(intent,control) {
        if(applying||diagnosticRunning)return;
        if(!allowed()){alert("Administrator playlist-move permission is required. No requests were sent.");return;}
        var sock=window.socket;
        if(!sock||!sock.connected||typeof sock.emit!=="function"||typeof sock.on!=="function"){
            alert("CyTube's main socket is not connected. No requests were sent.");return;
        }
        // V171: pin the socket/engine generation for this run. A reconnect invalidates it.
        var runSocketId=String(sock.id||"none");
        var runEngineId=String(sock.io&&sock.io.engine&&sock.io.engine.id||"none");
        function socketStableForRun(){
            return window.socket===sock && !!sock.connected &&
                String(sock.id||"none")===runSocketId &&
                String(sock.io&&sock.io.engine&&sock.io.engine.id||"none")===runEngineId;
        }
        var snapshotKey=C.undoPrefix+canonicalStorageChannelName()+":v116-first-batch-checkpoint";
        var pendingKey=C.undoPrefix+canonicalStorageChannelName()+":v116-pending-target";
        var checkpoint,pending;
        try{
            checkpoint=JSON.parse(getStore(snapshotKey)||"null");
            pending=JSON.parse(getStore(pendingKey)||"null");
        }catch(e){alert("The saved V116 recovery data could not be read. No requests were sent.");return;}
        if(!checkpoint||!Array.isArray(checkpoint.order)||!pending||!Array.isArray(pending.targetOrder)){
            alert("The V116 original checkpoint or pending target is missing. No requests were sent.");return;
        }
        var liveEntries=queueEntries(),live=liveEntries.map(function(x){return String(x.uid);}),current=String(currentUid());
        var identities=liveEntries.map(function(x){return [String(x.uid),dbn181Identity(x)];});
        var identityByUid=new Map(identities), checkpointUidSet=new Set(checkpoint.order.map(String));
        var liveUidSet=new Set(live), remapped=false;
        if(!current||current==="null"||live.length!==checkpoint.order.length||live.length!==pending.targetOrder.length||
           liveUidSet.size!==live.length||checkpointUidSet.size!==live.length||new Set(pending.targetOrder.map(String)).size!==live.length||pending.checkpointKey!==snapshotKey){
            alert("V181 recovery blocked: invalid checkpoint or changed entry count. No requests were sent.");return;
        }
        try {
            var manifest=pending.v181Identity;
            if(manifest){
                if(!Array.isArray(manifest.checkpointOrder)||!exactOrderMatches(checkpoint.order.map(String),manifest.checkpointOrder)||!Array.isArray(manifest.entries))throw new Error("Original checkpoint or identity manifest does not match.");
                var savedMap=new Map(manifest.entries.map(function(pair){return [String(pair[0]),pair[1]];}));
                var sameIdentity=manifest.entries.length===live.length&&pending.targetOrder.every(function(uid){return liveUidSet.has(String(uid))&&savedMap.has(String(uid))&&dbn185Same(savedMap.get(String(uid)),identityByUid.get(String(uid)));});
                if(!sameIdentity){throw new Error("Media identity changed. Use INSPECT / RECOVER MISSING VIDEOS for verified UID remapping before resuming.");}
            }else if(!live.every(function(uid){return checkpointUidSet.has(uid);})||!pending.targetOrder.every(function(uid){return liveUidSet.has(String(uid));})){
                throw new Error("Legacy checkpoint has only UIDs, not saved media identities. Old target cannot be safely reconstructed. Original records preserved.");
            }
        } catch(e){alert("V181 RECOVERY BLOCKED: "+String(e.message||e)+" No requests were sent.");return;}
        function saveContinuation(record){
            record.v181Identity={checkpointOrder:checkpoint.order.map(String),entries:identities};
            return setStore(pendingKey,JSON.stringify(record));
        }
        // Release DOM references before a long shuffle.
        liveEntries=null;

        var currentIndex=live.indexOf(current);
        if(currentIndex<0){alert("The currently playing video is missing from the live queue. No requests were sent.");return;}

        // V123 authoritative preflight: reuse the diagnostic's fresh server response when safe.
        // This avoids a second request that can hit CyTube's one-per-60-seconds URL rate limit.
        var serverOrder=[];
        try {
            var cached=window.__DBN_V123_AUTHORITATIVE_PLAYLIST_CACHE__;
            var cacheAge=cached?Date.now()-cached.at:Infinity;
            var cacheUsable=!!cached && cacheAge>=0 && cacheAge<60000 &&
                cached.channel===channelName() && cached.socket===sock &&
                Array.isArray(cached.order) && exactOrderMatches(cached.order,live);
            if(cacheUsable) {
                serverOrder=cached.order.slice();
            } else {
                // No valid fresh cache: wait out the global request cooldown, then make one request.
                await waitForDbnPlaylistRequestCooldown();
                if(!socketStableForRun()) throw new Error("CyTube's socket changed while waiting for the playlist-request cooldown.");
                var serverPayload=await new Promise(function(resolve,reject){
                    var done=false,timer=null;
                    function cleanup(){
                        if(timer)window.clearTimeout(timer);
                        if(typeof sock.off==="function")sock.off("playlist",onPlaylist);
                        else if(typeof sock.removeListener==="function")sock.removeListener("playlist",onPlaylist);
                    }
                    function finish(err,data){if(done)return;done=true;cleanup();if(err)reject(err);else resolve(data);}
                    function onPlaylist(data){finish(null,data);}
                    sock.on("playlist",onPlaylist);
                    timer=window.setTimeout(function(){finish(new Error("No authoritative server playlist response within 15 seconds."));},15000);
                    try{markDbnPlaylistRequest(); sock.emit("requestPlaylist");}catch(e){finish(e);}
                });
                if(window.socket!==sock||!sock.connected)throw new Error("CyTube disconnected during authoritative preflight.");
                var serverEntries=Array.isArray(serverPayload)?serverPayload:
                    (serverPayload&&Array.isArray(serverPayload.playlist)?serverPayload.playlist:
                    (serverPayload&&Array.isArray(serverPayload.queue)?serverPayload.queue:
                    (serverPayload&&Array.isArray(serverPayload.items)?serverPayload.items:null)));
                if(!serverEntries)throw new Error("The server response did not contain a readable playlist.");
                serverOrder=serverEntries.map(function(entry){return entry&&entry.uid!=null?String(entry.uid):null;}).filter(function(uid){return uid!==null;});
                if(!exactOrderMatches(serverOrder,live))throw new Error("The authoritative server playlist does not exactly match the browser queue. Server entries: "+serverOrder.length+"; browser entries: "+live.length+".");
            }
            if(!exactOrderMatches(serverOrder,live))throw new Error("The authoritative server playlist does not exactly match the browser queue.");
        } catch(preflightError) {
            alert("SAFE RESUME BLOCKED BEFORE ANY MOVE REQUESTS.\\nReason: "+String(preflightError&&preflightError.message||preflightError)+"\\nThe original V116 checkpoint and pending target were not changed. Refresh the preview and run the read-only diagnostic again before proceeding.");
            return;
        }

        if(!socketStableForRun()||!exactOrderMatches(fullQueueOrder(),live)||String(currentUid())!==current){alert("V181 preflight changed. No requests sent.");return;}
        if(remapped&&!window.confirm("V181 UID RECOVERY PREVIEW\n\nAll "+live.length+" entries matched one-to-one by saved media identity. The server and browser UID order match. The original checkpoint will remain unchanged. The target will protect the current video.\n\nAccept this recovered target? No moves have been sent."))return;
        var target=pending.targetOrder.map(String).filter(function(uid){return uid!==current;});
        target.splice(currentIndex,0,current);
        if(target.length!==live.length||new Set(target).size!==target.length||
           target[currentIndex]!==current||target.filter(function(uid){return uid===current;}).length!==1){
            alert("The saved target cannot be reconciled with the current playing video at its live position. No requests were sent.");return;
        }
        var moves,legacyCount;
        try{moves=buildMovePlanProtectingCurrent(live,target,current);legacyCount=dbn183LegacyProtectedPlan(live,target,current).length;}
        catch(e){alert("The resumed move plan failed validation: "+String(e.message||e)+". No requests were sent.");return;}
        if(!queueEntries().every(function(x){return identityByUid.has(String(x.uid))&&dbn185Same(identityByUid.get(String(x.uid)),dbn181Identity(x));})) {alert("V181 media identities changed during preflight. No requests sent.");return;}
        if(!moves.length){
            dbn228ResumeChannel=null;
            saveContinuation({targetOrder:target,currentUid:current,checkpointKey:snapshotKey,
                purpose:"V116 resumable full-shuffle target",completed:true,completedAt:new Date().toISOString()});
            dbn184Publish("DBN SHUFFLE ALREADY COMPLETE\nChannel: "+channelName()+"\nServer/browser order matches protected target: true\nNo move requests were needed.");
            status("Shuffle already complete • full queue matches target");return;
        }
        if(v165TenMoveTestMode && moves.length < 10){alert("The saved shuffle target has fewer than 10 remaining moves. No requests were sent.");v165TenMoveTestMode=false;return;}
        var batchSize=v127OneMoveMode?1:v165TenMoveTestMode?10:20,batchCount=Math.ceil(moves.length/batchSize);
        var warning=plan&&plan.warning?plan.warning:"";
        var confirmation=[
            "CONTINUE DBN BROADCAST SHUFFLE",
            "",
            "Live playlist entries: "+live.length,
            "V182 planner moves: "+legacyCount,
            "V183 optimized planner moves: "+moves.length,
            (v165TenMoveTestMode?"TEST MOVE REQUESTS: exactly 10, then stop":"Move requests remaining: "+moves.length),
            (v127OneMoveMode?"Diagnostic batches of exactly 1 move: ":v165TenMoveTestMode?"Test batches: exactly 1 batch of 10":"Batches of up to "+batchSize+": "+batchCount),
            "Speed mode: "+dbn192Speed+" (minimum "+(dbn192Floors[dbn192Speed]||150)+" ms)",
            "Currently playing UID: "+current,
            "Its current index: "+currentIndex,
            "The active video will never be used as a move source.",
            "The active video is pinned at its current index in this resumed target.",
            "The original pre-test queue checkpoint remains saved.",
            warning?"COUNT WARNING: "+warning:"",
            "",
            "Each batch requires matching server confirmations and full-queue verification.",
            "If playback advances, full shuffle pauses, verifies server order, and replans around the newly active video. Controlled tests still stop safely.",
            "No automatic retries will occur.",
            "",
            "This will continue changing the live playlist. Keep the page open and do not manually edit the queue.",
            "",
            v127OneMoveMode?"Proceed with the one-move diagnostic test?":v165TenMoveTestMode?"Proceed with the controlled 10-move test?":"Proceed with the full shuffle?"
        ].filter(Boolean).join("\n");
        if((intent!==dbn198Intent || v127OneMoveMode || v165TenMoveTestMode) && !window.confirm(confirmation))return;
        var q=window.PL_ACTION_QUEUE||null;
        if(currentUid()!==current||!exactOrderMatches(fullQueueOrder().map(String),live)||
           !allowed()||!sock.connected||(q&&(q._lock||(q._q&&q._q.length)))){
            alert("Preflight changed after confirmation. No requests were sent.");return;
        }
        var confirmed=0,verified=0,failedBatch=0,requestsSent=0,started=Date.now(),expectedLive=live.slice();
        var speedMode=dbn192Speed, floor=dbn192Floors[speedMode]||150;
        var paceMs=500, fastStreak=0, minPace=500;
        var paceStats={requested:0,actual:0,waits:0,slow:0,severe:0,fast:0,accelerations:0,slowdowns:0,maxOvershoot:0,buckets:{}};
        var planDelta=0;
        // V194: accelerate only on consecutive quick confirmations; back off on slower responses.
        function adjustPacing(elapsed){
            var before=paceMs;
            if(elapsed>1000){paceStats.severe++;paceMs=2000;fastStreak=0;}
            else if(elapsed>350){paceStats.slow++;paceMs=Math.min(2000,paceMs+250);fastStreak=0;}
            else {paceStats.fast++;if(++fastStreak>=10){paceMs=Math.max(floor,paceMs-250);fastStreak=0;}}
            if(paceMs>before)paceStats.slowdowns++;
            if(paceMs<before)paceStats.accelerations++;
        }
        var initialOptimizedCount=moves.length, timing={pace:0,settle:0,recovery:0,final:0,recoveryCooldown:0};
        var recoveryDetails=[];
        function recoveryRestartPace(previousPace, healthy){
            return healthy ? Math.max(500,Math.min(2000,previousPace)) : 2000;
        }
        var replans=0, plannedTotal=moves.length, batchBase=0;
        var modal=null,applyButton=null,timerInterval=null,timersEl=null,runFailed=false;
        var v127Trace=[],v127TraceHandlers=[],v127Start=Date.now();
        var v157JournalKey=C.undoPrefix+canonicalStorageChannelName()+":v157-execution-journal";
        var v157Journal={version:"V157",channel:channelName(),startedAt:new Date().toISOString(),updatedAt:null,events:[]};
        function v157Fingerprint(order){
            var h=2166136261,joined=(order||[]).join("|");
            for(var hi=0;hi<joined.length;hi++){h^=joined.charCodeAt(hi);h=Math.imul(h,16777619);}
            return ("00000000"+(h>>>0).toString(16)).slice(-8);
        }
        function v157Log(type,move,detail,order){
            if(!v127OneMoveMode&&!v165TenMoveTestMode&&/^(v167-playback-before-move|move-request|server-moveVideo-event|v167-playback-after-confirmation|browser-queue-verified|v167-playback-event)$/.test(type))return;
            var q=(order||fullQueueOrder()).map(String);
            v157Journal.events.push({
                n:v157Journal.events.length+1,ms:Date.now()-v127Start,at:new Date().toISOString(),
                type:type,move:move||"",detail:detail||"",
                socketConnected:!!(window.socket&&window.socket.connected),
                socketId:String(window.socket&&window.socket.id||"none"),
                runSocketConnected:!!sock.connected,
                runSocketId:String(sock.id||"none"),
                runSocketIsWindowSocket:sock===window.socket,
                runSocketManagerIsWindowManager:!!(sock.io&&window.socket&&window.socket.io&&sock.io===window.socket.io),
                runSocketEngineIsWindowEngine:!!(sock.io&&sock.io.engine&&window.socket&&window.socket.io&&window.socket.io.engine&&sock.io.engine===window.socket.io.engine),
                runSocketEngineId:String(sock.io&&sock.io.engine&&sock.io.engine.id||"none"),
                windowSocketEngineId:String(window.socket&&window.socket.io&&window.socket.io.engine&&window.socket.io.engine.id||"none"),
                currentUid:String(currentUid()),queueCount:q.length,queueFingerprint:v157Fingerprint(q),
                queueFirst:q.slice(0,12).join(","),queueLast:q.slice(-12).join(",")
            });
            if(v157Journal.events.length>200)v157Journal.events.splice(0,v157Journal.events.length-200);
            v157Journal.updatedAt=new Date().toISOString();
            try{setStore(v157JournalKey,JSON.stringify(v157Journal));}catch(journalError){v127Record("journal-write-error",String(journalError&&journalError.message||journalError));}
        }
        dbn184Publish("DBN SHUFFLE IN PROGRESS\nChannel: "+channelName()+"\nPlanned moves: "+moves.length+"\nNo final verification yet.",false);
        v157Log("operation-start","","moves="+moves.length+"; current="+current,live);
        function v127Record(label,detail){v127Trace.push("+"+(Date.now()-v127Start)+"ms "+label+(detail?" • "+detail:""));if(v127Trace.length>100)v127Trace.shift();}
        function v127Attach(t,n,tag){if(!t||typeof t.on!=="function")return;var h=function(v){var d=v&&typeof v==="object"?(v.message||v.description||v.type||"object"):String(v==null?"":v);v127Record(tag+" "+n,String(d).slice(0,180));};try{t.on(n,h);v127TraceHandlers.push({target:t,eventName:n,handler:h});}catch(e){}}
        function v127AttachSocket(x){if(!x)return;["connect","disconnect","connect_error","connect_timeout","error","reconnect","reconnect_attempt","reconnect_error","reconnect_failed","moveVideo","mediaUpdate","playlist"].forEach(function(n){v127Attach(x,n,"socket");});if(typeof x.onAny==="function"){var h=function(n){v127Record("incoming "+String(n));};try{x.onAny(h);v127TraceHandlers.push({target:x,eventName:"__onAny",handler:h});}catch(e){}}if(typeof x.onAnyOutgoing==="function"){var h2=function(n){v127Record("outgoing "+String(n));};try{x.onAnyOutgoing(h2);v127TraceHandlers.push({target:x,eventName:"__onAnyOutgoing",handler:h2});}catch(e){}}if(x.io){["reconnect_attempt","reconnect","reconnect_error","reconnect_failed","error","ping","pong"].forEach(function(n){v127Attach(x.io,n,"manager");});if(x.io.engine)["close","error","upgrade","upgradeError","heartbeat"].forEach(function(n){v127Attach(x.io.engine,n,"engine");});}}
        var v127Socket=window.socket;v127AttachSocket(v127Socket);v127Record("diagnostic armed","socketId="+String(v127Socket&&v127Socket.id||"none")+" connected="+String(!!(v127Socket&&v127Socket.connected))+" engineId="+String(v127Socket&&v127Socket.io&&v127Socket.io.engine&&v127Socket.io.engine.id||"none"));
        var jqueryFx=window.jQuery&&window.jQuery.fx,oldFx=jqueryFx?jqueryFx.off:undefined;
        try{
            applying=true;diagnosticRunning=true;
            modal=createModal();applyButton=modal.querySelector(".dbn-bs-apply");
            timersEl=modal.querySelector(".dbn-bs-timers");
            timersEl.style.display="grid";
            function updateTimerDisplay(){
                var elapsed=Math.max(0,(Date.now()-started-dbn228PausedMs(control))/1000);
                var rate=confirmed/Math.max(.001,elapsed);
                var remaining=Math.max(0,plannedTotal-confirmed);
                var eta=control.phase==="paused"?"Paused":control.phase==="pausing"?"Pausing…":control.phase==="stopping"?"Stopping…":remaining===0?"00:00:00":(rate>0?duration(remaining/rate):"Calculating...");
                timersEl.querySelector(".dbn-bs-elapsed").textContent=duration(elapsed);
                timersEl.querySelector(".dbn-bs-eta").textContent=eta;
                timersEl.querySelector(".dbn-bs-move-progress").textContent="Moves: "+confirmed+" / "+plannedTotal+" ("+(plannedTotal?Math.min(100,100*confirmed/plannedTotal).toFixed(1):"100")+"% of current plan)";
                timersEl.querySelector(".dbn-bs-batch-progress").textContent="Batches verified: "+verified+" / "+batchCount;
                timersEl.querySelector(".dbn-bs-failed-progress").textContent="Failed batches: "+(runFailed&&failedBatch>verified?1:0);
            }
            updateTimerDisplay();
            timerInterval=window.setInterval(updateTimerDisplay,1000);
            status("Shuffle approved • initializing safely • no moves sent yet");
            if(!saveContinuation({targetOrder:target.slice(),currentUid:current,
                checkpointKey:snapshotKey,purpose:"V116 resumable full-shuffle target",updatedAt:new Date().toISOString()})){
                throw new Error("Could not update the saved continuation target. No move requests were sent.");
            }
            updateUndoButton();
            applyButton.disabled=true;applyButton.textContent="FULL SHUFFLE IN PROGRESS...";
            dbn228ResumeChannel=null;
            dbn228Phase(control,"running");
            modal.querySelectorAll(".dbn-bs-kind").forEach(function(x){x.disabled=true;});

        function removeListener(handler){
            if(typeof sock.off==="function")sock.off("moveVideo",handler);
            else if(typeof sock.removeListener==="function")sock.removeListener("moveVideo",handler);
        }

        // V176: fetch and reconcile one authoritative full-playlist result at the end of a completed run.
        // A moveVideo acknowledgement and a matching browser queue are not sufficient.
        async function fetchAuthoritativeBatchOrder(expectedOrder,batchNumber,previousOrder){
            var cooldownStarted=Date.now();
            await waitForDbnPlaylistRequestCooldown();
            if(batchNumber==="playback recovery")timing.recoveryCooldown+=Date.now()-cooldownStarted;
            if (!socketStableForRun()) throw new Error("The socket changed while waiting for CyTube's playlist-request cooldown. No move was retried and no later batch will be sent.");
            return new Promise(function(resolve,reject){
                var done=false,timer=null;
                function cleanup(){
                    if(timer)window.clearTimeout(timer);
                    if(typeof sock.off==="function")sock.off("playlist",onPlaylist);
                    else if(typeof sock.removeListener==="function")sock.removeListener("playlist",onPlaylist);
                }
                function finish(err,value){
                    if(done)return;
                    done=true;cleanup();
                    if(err)reject(err);else resolve(value);
                }
                function reconcile(reason){
                    if(done)return;
                    if(timer)window.clearTimeout(timer);
                    if(typeof sock.off==="function")sock.off("playlist",onPlaylist);
                    else if(typeof sock.removeListener==="function")sock.removeListener("playlist",onPlaylist);
                    v157Log("post-batch-reconciliation-started","batch "+batchNumber,
                        String(reason||"socket generation changed")+"; no move retry",fullQueueOrder());
                    fetchAuthoritativeAfterInterruption(previousOrder,expectedOrder,batchNumber,
                        {from:"batch",after:"batch-end"}).then(function(result){
                            if(result.state==="applied"){
                                v157Log("post-batch-timeout-reconciled","batch "+batchNumber,
                                    "freshAuthoritativePlaylistMatchesExpectedOrder=true; no move retry",result.order);
                                finish(null,result.order);
                            }else if(result.state==="not-applied"){
                                finish(new Error("POST-BATCH RECONCILIATION: the fresh authoritative playlist matches the order before this batch. The batch was not applied. No move request was retried and no later batch will be sent."));
                            }else{
                                finish(new Error("POST-BATCH RECONCILIATION: the fresh authoritative playlist matches neither the order before nor after this batch. Result is indeterminate. No move request was retried and no later batch will be sent."));
                            }
                        }).catch(function(error){
                            finish(new Error("POST-BATCH RECONCILIATION FAILED: "+String(error&&error.message||error)+
                                " No move request was retried and no later batch will be sent."));
                        });
                }
                function onPlaylist(payload){
                    var entries=Array.isArray(payload)?payload:
                        (payload&&Array.isArray(payload.playlist)?payload.playlist:
                        (payload&&Array.isArray(payload.queue)?payload.queue:
                        (payload&&Array.isArray(payload.items)?payload.items:null)));
                    if(!entries){
                        finish(new Error("The server responded to the post-batch playlist request without a readable playlist array. No later batch will be sent."));
                        return;
                    }
                    var serverOrder=entries.map(function(item){return item&&item.uid!=null?String(item.uid):null;});
                    if(serverOrder.some(function(uid){return uid===null;})){
                        finish(new Error("The authoritative server playlist contained an entry without a UID after batch "+batchNumber+". No later batch will be sent."));
                        return;
                    }
                    if(!socketStableForRun()){
                        reconcile("socket or engine generation changed while waiting for the post-batch playlist");
                        return;
                    }
                    if(!exactOrderMatches(serverOrder,expectedOrder)){
                        v157Log("authoritative-server-batch-mismatch","batch "+batchNumber,
                            "serverCount="+serverOrder.length+"; expectedCount="+expectedOrder.length+
                            "; serverFingerprint="+v157Fingerprint(serverOrder)+
                            "; expectedFingerprint="+v157Fingerprint(expectedOrder),serverOrder);
                        finish(new Error("AUTHORITATIVE SERVER VERIFICATION FAILED after batch "+batchNumber+
                            ". CyTube's freshly requested server playlist does not match the expected order. "+
                            "Server entries="+serverOrder.length+"; expected entries="+expectedOrder.length+
                            "; server fingerprint="+v157Fingerprint(serverOrder)+
                            "; expected fingerprint="+v157Fingerprint(expectedOrder)+
                            ". No later batch will be sent and no move request will be retried."));
                        return;
                    }
                    v157Log("authoritative-server-batch-verified","batch "+batchNumber,
                        "exactExpectedOrder=true; entries="+serverOrder.length+
                        "; fingerprint="+v157Fingerprint(serverOrder),serverOrder);
                    finish(null,serverOrder);
                }
                sock.on("playlist",onPlaylist);
                timer=window.setTimeout(function(){
                    reconcile("timed out waiting for the original socket's post-batch playlist response");
                },15000);
                if(!socketStableForRun()){
                    reconcile("socket or engine generation changed before post-batch verification began");
                    return;
                }
                if(typeof sock.emit!=="function"){
                    finish(new Error("CyTube's original socket cannot request the authoritative playlist. No later batch will be sent."));
                    return;
                }
                try{markDbnPlaylistRequest(); sock.emit("requestPlaylist");}
                catch(e){reconcile("the original socket failed to request the post-batch playlist: "+String(e&&e.message||e));}
            });
        }
        // V171: after an interrupted move, never resend it. Wait for a connected
        // socket generation, request the authoritative playlist once, and classify
        // the result as applied, not applied, or indeterminate.
        async function fetchAuthoritativeAfterInterruption(previousOrder,expectedOrder,batchNumber,move){
            status("Connection interrupted • waiting up to 90 seconds for reconnection • no move will be retried");
            var deadline=Date.now()+90000,candidate=null;
            while(Date.now()<deadline){
                candidate=window.socket;
                if(candidate&&candidate.connected&&typeof candidate.on==="function"&&typeof candidate.emit==="function")break;
                await new Promise(function(resolve){window.setTimeout(resolve,100);});
            }
            if(!candidate||!candidate.connected||typeof candidate.on!=="function"||typeof candidate.emit!=="function")
                throw new Error("The socket did not reconnect within 90 seconds after move "+move.from+" -> "+move.after+". The move result remains unknown; no retry was made.");
            await waitForDbnPlaylistRequestCooldown();
            if(window.socket!==candidate||!candidate.connected)
                throw new Error("The socket changed while waiting for the playlist-request cooldown. The move result remains unknown; no retry was made.");
            return await new Promise(function(resolve,reject){
                var done=false,timer=null;
                function cleanup(){
                    if(timer)window.clearTimeout(timer);
                    if(typeof candidate.off==="function")candidate.off("playlist",onPlaylist);
                    else if(typeof candidate.removeListener==="function")candidate.removeListener("playlist",onPlaylist);
                }
                function finish(err,value){if(done)return;done=true;cleanup();if(err)reject(err);else resolve(value);}
                function onPlaylist(payload){
                    var entries=Array.isArray(payload)?payload:
                        (payload&&Array.isArray(payload.playlist)?payload.playlist:
                        (payload&&Array.isArray(payload.queue)?payload.queue:
                        (payload&&Array.isArray(payload.items)?payload.items:null)));
                    if(!entries){finish(new Error("The reconnected socket returned no readable authoritative playlist."));return;}
                    var order=entries.map(function(item){return item&&item.uid!=null?String(item.uid):null;});
                    if(order.some(function(uid){return uid===null;})){finish(new Error("The reconnected server playlist contained an entry without a UID."));return;}
                    if(window.socket!==candidate||!candidate.connected){finish(new Error("The socket changed again while the authoritative playlist was being retrieved."));return;}
                    if(exactOrderMatches(order,expectedOrder)){
                        v157Log("interrupted-move-authoritatively-applied",String(move.from)+" -> "+String(move.after),
                            "batch="+batchNumber+"; serverOrderMatchesExpectedStep=true; noRetry=true",order);
                        finish(null,{state:"applied",order:order});
                    }else if(exactOrderMatches(order,previousOrder)){
                        v157Log("interrupted-move-authoritatively-not-applied",String(move.from)+" -> "+String(move.after),
                            "batch="+batchNumber+"; serverOrderMatchesPreviousStep=true; noRetry=true",order);
                        finish(null,{state:"not-applied",order:order});
                    }else{
                        v157Log("interrupted-move-authoritative-order-unknown",String(move.from)+" -> "+String(move.after),
                            "batch="+batchNumber+"; serverFingerprint="+v157Fingerprint(order)+
                            "; previousFingerprint="+v157Fingerprint(previousOrder)+
                            "; expectedFingerprint="+v157Fingerprint(expectedOrder),order);
                        finish(null,{state:"indeterminate",order:order});
                    }
                }
                candidate.on("playlist",onPlaylist);
                timer=window.setTimeout(function(){
                    finish(new Error("Timed out requesting the authoritative playlist after socket reconnection. The move result remains unknown; no retry was made."));
                },15000);
                try{markDbnPlaylistRequest(); candidate.emit("requestPlaylist");}
                catch(e){finish(new Error("Could not request the authoritative playlist after reconnection: "+String(e&&e.message||e)));}
            });
        }
        function duration(seconds){
            seconds=Math.max(0,Math.ceil(seconds));
            var h=Math.floor(seconds/3600),m=Math.floor((seconds%3600)/60),z=seconds%60;
            return h?h+":"+String(m).padStart(2,"0")+":"+String(z).padStart(2,"0")
                :m+":"+String(z).padStart(2,"0");
        }
        function progress(){
            var elapsed=Math.max(.001,(Date.now()-started-dbn228PausedMs(control))/1000),rate=confirmed/elapsed;
            var eta=rate>0?duration((plannedTotal-confirmed)/rate):"calculating";
            if(timersEl)updateTimerDisplay();
            status("Shuffle • "+confirmed+"/"+plannedTotal+" confirmed • "+verified+"/"+batchCount+
                " batches verified • elapsed "+duration(elapsed)+" • ETA "+eta);
        }
        // Do not enter a paused/stopped state while a move is unresolved. The
        // existing loop has acknowledged and settled every move before this gate.
        async function dbn228SafeBoundary(){
            if(control.controlled||control.phase==="running")return;
            if(confirmed!==requestsSent)throw Error("Cannot pause or stop with an unresolved move; existing recovery is required.");
            if(!saveContinuation({targetOrder:target.slice(),currentUid:current,
                checkpointKey:snapshotKey,purpose:"V116 resumable full-shuffle target",
                confirmedMoves:confirmed,verifiedBatches:verified,updatedAt:new Date().toISOString()})){
                throw Error("Could not save shuffle progress. Stopped before another move; inspect the existing checkpoint.");
            }
            if(control.phase==="pausing"){
                dbn228Phase(control,"paused");
                status("PAUSED • "+confirmed+" moves confirmed • checkpoint saved");
                dbn184Publish("DBN SHUFFLE PAUSED\nChannel: "+channelName()+"\nMoves confirmed: "+confirmed+" / "+plannedTotal+"\nCheckpoint and target preserved. No further moves until Resume.",false);
                updateTimerDisplay();
                if(control.phase==="paused")await new Promise(function(resolve){control.wake=resolve;});
            }
            if(control.phase==="stopping"){
                control.userStopped=true;
                throw Error("Stopped by administrator after saving confirmed shuffle progress.");
            }
            if(control.phase!=="running")throw Error("Unexpected shuffle control state; stopped safely.");
            if(!allowed()||!socketStableForRun()||control.channel!==canonicalStorageChannelName())
                throw Error("Connection, channel or permission changed while paused. Resume the saved shuffle after reopening.");
            var aq=window.PL_ACTION_QUEUE||null;
            if((aq&&(aq._lock||(aq._q&&aq._q.length)))||!exactOrderMatches(fullQueueOrder().map(String),expectedLive)||
                !queueEntries().every(function(x){return identityByUid.has(String(x.uid))&&dbn185Same(identityByUid.get(String(x.uid)),dbn181Identity(x));}))
                throw Error("The playlist changed while paused. No more moves sent; inspect the saved checkpoint.");
            // Playback changes are processed by the existing verified replan before dispatch.
            paceMs=Math.max(500,paceMs);fastStreak=0;
            dbn184Publish("DBN SHUFFLE IN PROGRESS\nChannel: "+channelName()+"\nConfirmed moves: "+confirmed+" / "+plannedTotal+"\nNo final verification yet.",false);
            status("Resumed • verified saved position");
            updateTimerDisplay();
        }
        function simulate(startOrder,batch){
            var out=startOrder.slice();
            batch.forEach(function(move){
                var ix=out.indexOf(String(move.uid));
                if(ix<0)throw new Error("Move source UID "+move.uid+" disappeared from simulated queue.");
                out.splice(ix,1);
                if(move.after==="prepend")out.unshift(String(move.uid));
                else{
                    var ai=out.indexOf(String(move.after));
                    if(ai<0)throw new Error("Move anchor UID "+move.after+" disappeared from simulated queue.");
                    out.splice(ai+1,0,String(move.uid));
                }
            });
            return out;
        }
            async function replanForPlayback(){
                var recoveryStarted=Date.now();
                if(v127OneMoveMode||v165TenMoveTestMode)throw new Error("Playback advanced during controlled test; stopped safely.");
                var previousPace=paceMs, previousCurrent=current, previousCooldown=timing.recoveryCooldown;
                paceMs=2000;fastStreak=0;
                if(++replans>100)throw new Error("Playback recovery limit reached; continue manually.");
                if(confirmed!==requestsSent||!allowed()||!socketStableForRun())throw new Error("Playback recovery blocked: unresolved move, permission, or socket change.");
                status("Playback advanced • waiting for authoritative playlist verification");
                var authoritative=await fetchAuthoritativeBatchOrder(expectedLive,"playback recovery",expectedLive);
                var deadline=Date.now()+15000;
                var nextCurrent=null, nextIndex=-1;
                while(Date.now()<deadline){
                    if(!allowed()||!socketStableForRun())throw new Error("Connection or permission changed during playback recovery.");
                    var aq=window.PL_ACTION_QUEUE||null;
                    nextCurrent=String(currentUid()); nextIndex=authoritative.indexOf(nextCurrent);
                    if(nextIndex>=0&&(!aq||(!aq._lock&&(!aq._q||!aq._q.length)))&&exactOrderMatches(fullQueueOrder().map(String),authoritative))break;
                    nextIndex=-1;
                    await new Promise(function(resolve){window.setTimeout(resolve,100);});
                }
                if(nextIndex<0||!exactOrderMatches(authoritative,expectedLive))throw new Error("Playback recovery could not verify the live queue.");
                var revised=target.filter(function(uid){return uid!==nextCurrent;});
                revised.splice(nextIndex,0,nextCurrent);
                var oldRemaining=Math.max(0,plannedTotal-confirmed);
                var remaining=buildMovePlanProtectingCurrent(authoritative,revised,nextCurrent);
                var delta=remaining.length-oldRemaining;planDelta+=delta;
                if(!queueEntries().every(function(x){return identityByUid.has(String(x.uid))&&dbn185Same(identityByUid.get(String(x.uid)),dbn181Identity(x));}))throw new Error("Media identity changed during playback recovery.");
                if(!allowed()||!socketStableForRun()||String(currentUid())!==nextCurrent||!exactOrderMatches(fullQueueOrder().map(String),authoritative))throw new Error("Playback recovery changed during validation; no further moves sent.");
                if(!saveContinuation({targetOrder:revised.slice(),currentUid:nextCurrent,checkpointKey:snapshotKey,purpose:"V116 resumable full-shuffle target",confirmedMoves:confirmed,verifiedBatches:verified,updatedAt:new Date().toISOString()}))throw new Error("Could not save playback recovery target.");
                current=nextCurrent; currentIndex=nextIndex; target=revised; expectedLive=authoritative.slice(); moves=remaining;
                plannedTotal=confirmed+moves.length; batchBase=verified; batchCount=verified+Math.ceil(moves.length/batchSize);
                v157Log("playback-replanned","","active="+current+"; remaining="+moves.length,expectedLive);
                // A fully acknowledged, authoritatively verified playback-only change
                // is not a connection failure. Resume conservatively at >=500 ms.
                paceMs=recoveryRestartPace(previousPace,socketStableForRun()&&allowed());
                var recoveryElapsed=Date.now()-recoveryStarted;
                timing.recovery+=recoveryElapsed;
                recoveryDetails.push("#"+replans+" UID "+previousCurrent+" -> "+current+"; previous remaining="+oldRemaining+"; remaining="+moves.length+"; delta="+delta+"; cooldown="+((timing.recoveryCooldown-previousCooldown)/1000).toFixed(1)+"s; total="+(recoveryElapsed/1000).toFixed(1)+"s; restart="+paceMs+"ms");
                progress();
            }
            if(jqueryFx)jqueryFx.off=true;
            shufflePass: while(true){
            for(var offset=0;offset<moves.length;offset+=batchSize){
                failedBatch=batchBase+Math.floor(offset/batchSize)+1;
                var batch=moves.slice(offset,offset+batchSize);
                if(!allowed()||!socketStableForRun())throw new Error("Permission or socket generation changed before batch "+failedBatch+". Reopen the preview after the connection is stable; no move was sent.");
                if(String(currentUid())!==current){await replanForPlayback();continue shufflePass;}
                if(!exactOrderMatches(fullQueueOrder().map(String),expectedLive))throw new Error("The live queue changed unexpectedly before batch "+failedBatch+". No more moves were sent.");
                var actionQueue=window.PL_ACTION_QUEUE||null;
                if(actionQueue&&(actionQueue._lock||(actionQueue._q&&actionQueue._q.length)))throw new Error("CyTube's browser playlist action queue was busy before batch "+failedBatch+".");
                var expectedAfter=simulate(expectedLive,batch);
                if(expectedAfter.indexOf(current)<0||
                   batch.some(function(m){return String(m.uid)===current;})){
                    throw new Error("Safety check failed: the active video is missing from the simulated queue or appears as a move source.");
                }
                status("Shuffle batch "+failedBatch+"/"+batchCount+" • sending "+batch.length+" requests");
                // V134: serialize moves and wait for CyTube's server-side moveVideo
                // confirmation before sending the next request. CyTube processes moveMedia
                // through an asynchronous semaphore; an immediate requestPlaylist can
                // capture an intermediate state and is also throttled to once per 60 seconds.
                for(var bi=0;bi<batch.length;bi++){
                    var move=batch[bi];
                    if(requestsSent>0){
                        status("Shuffle • pacing next move ("+paceMs+" ms)");
                        var paceStarted=Date.now(), requestedPace=paceMs;
                        await new Promise(function(resolve){window.setTimeout(resolve,requestedPace);});
                        var actualWait=Date.now()-paceStarted;
                        timing.pace+=actualWait;paceStats.requested+=requestedPace;paceStats.actual+=actualWait;paceStats.waits++;
                        paceStats.maxOvershoot=Math.max(paceStats.maxOvershoot,actualWait-requestedPace);
                        paceStats.buckets[requestedPace]=(paceStats.buckets[requestedPace]||0)+1;
                        minPace=Math.min(minPace,paceMs);
                    }
                    if(control.phase!=="running"&&!control.controlled)await dbn228SafeBoundary();
                    if(!allowed()||!socketStableForRun())
                        throw new Error("Permission or socket connection was lost before move "+(bi+1)+" of batch "+failedBatch+".");
                    if(String(currentUid())!==current){await replanForPlayback();continue shufflePass;}
                    var actionQueueBefore=window.PL_ACTION_QUEUE||null;
                    var idleBefore=!actionQueueBefore||(!actionQueueBefore._lock&&(!actionQueueBefore._q||actionQueueBefore._q.length===0));
                    if(!idleBefore||!exactOrderMatches(fullQueueOrder().map(String),expectedLive))
                        throw new Error("The browser queue was not settled at the expected position before move "+(bi+1)+" of batch "+failedBatch+".");
                    var expectedStep=simulate(expectedLive,[move]);
                    status("Shuffle batch "+failedBatch+"/"+batchCount+" • awaiting server confirmation "+(bi+1)+"/"+batch.length);
                    var v167PlaybackBefore=String(currentUid());
                    var v167PlaybackEvents=[];
                    v157Log("v167-playback-before-move",String(move.from)+" -> "+String(move.after),"plCurrent="+v167PlaybackBefore+"; expectedAfter="+v157Fingerprint(expectedStep),expectedLive);
                    v157Log("move-request",String(move.from)+" -> "+String(move.after),"batch="+failedBatch+"; move="+(bi+1)+"/"+batch.length+"; expectedAfter="+v157Fingerprint(expectedStep)+"; v167PlaybackBefore="+v167PlaybackBefore,expectedLive);
                    var moveStarted=Date.now();
                    var moveWaitError=null;
                    try{
                        await new Promise(function(resolve,reject){
                        var done=false,timer=null,watcher=null,attached=[],playbackAttached=[];
                        function onPlaybackEvent(eventName,data){
                            var record={event:eventName,at:new Date().toISOString(),plCurrent:String(currentUid()),payload:data===undefined?null:data};
                            v167PlaybackEvents.push(record);
                            if(v167PlaybackEvents.length>30)v167PlaybackEvents.shift();
                            v157Log("v167-playback-event",eventName,"plCurrent="+record.plCurrent+"; payload="+JSON.stringify(record.payload),fullQueueOrder());
                        }
                        function attachPlayback(candidate){
                            if(!candidate||typeof candidate.on!=="function"||playbackAttached.some(function(x){return x.socket===candidate;}))return;
                            try{
                                var handlers={socket:candidate,setCurrent:function(data){onPlaybackEvent("setCurrent",data);},changeMedia:function(data){onPlaybackEvent("changeMedia",data);}};
                                candidate.on("setCurrent",handlers.setCurrent);
                                candidate.on("changeMedia",handlers.changeMedia);
                                playbackAttached.push(handlers);
                            }catch(playbackAttachError){v157Log("v167-playback-listener-error","",String(playbackAttachError&&playbackAttachError.message||playbackAttachError));}
                        }
                        function attach(candidate){
                            if(!candidate||typeof candidate.on!=="function"||attached.some(function(x){return x===candidate;}))return;
                            try{candidate.on("moveVideo",onMoveVideo);attached.push(candidate);}
                            catch(attachError){v127Record("confirmation-listener-attach-error",String(attachError&&attachError.message||attachError));}
                        }
                        function cleanup(){
                            if(timer)window.clearTimeout(timer);
                            if(watcher)window.clearInterval(watcher);
                            attached.forEach(function(candidate){
                                try{
                                    if(typeof candidate.off==="function")candidate.off("moveVideo",onMoveVideo);
                                    else if(typeof candidate.removeListener==="function")candidate.removeListener("moveVideo",onMoveVideo);
                                }catch(cleanupError){}
                            });
                            playbackAttached.forEach(function(h){
                                try{
                                    if(typeof h.socket.off==="function"){h.socket.off("setCurrent",h.setCurrent);h.socket.off("changeMedia",h.changeMedia);}
                                    else if(typeof h.socket.removeListener==="function"){h.socket.removeListener("setCurrent",h.setCurrent);h.socket.removeListener("changeMedia",h.changeMedia);}
                                }catch(playbackCleanupError){}
                            });
                            attached=[];playbackAttached=[];
                        }
                        function finish(error){
                            if(done)return;
                            done=true;cleanup();
                            if(error)reject(error);else resolve();
                        }
                        function onMoveVideo(data){
                            v157Log("server-moveVideo-event",String(data&&data.from)+" -> "+String(data&&data.after),
                                "expected="+move.from+" -> "+move.after+"; payload="+JSON.stringify(data||null)+"; listenerSockets="+attached.length+"; v167PlCurrentAtConfirmation="+String(currentUid())+"; playbackEvents="+JSON.stringify(v167PlaybackEvents),fullQueueOrder());
                            if(!data||Number(data.from)!==Number(move.from)||String(data.after)!==String(move.after)){
                                finish(new Error("Unexpected server moveVideo confirmation while waiting for move "+(bi+1)+" of batch "+failedBatch+". No further requests were sent."));
                                return;
                            }
                            finish(null);
                        }
                        // Keep the original operation socket listener, and also attach to
                        // any replacement window.socket observed while this one request is pending.
                        attach(sock);
                        attach(window.socket);
                        attachPlayback(sock);
                        attachPlayback(window.socket);
                        watcher=window.setInterval(function(){
                            var currentSocket=window.socket;
                            if(currentSocket&&currentSocket!==sock){attach(currentSocket);attachPlayback(currentSocket);}
                        },50);
                        timer=window.setTimeout(function(){
                            finish(new Error("Timed out waiting for CyTube's server confirmation of move "+(bi+1)+" of batch "+failedBatch+". No request was resent."));
                        },15000);
                        try{
                            if(!socketStableForRun()){
                                finish(new Error("CyTube socket or engine generation changed before move "+(bi+1)+" of batch "+failedBatch+". No request was sent."));
                                return;
                            }
                            if(String(currentUid())!==current||String(move.from)===String(currentUid())){finish(new Error("Playback changed immediately before dispatch; no request was sent."));return;}
                            sock.emit("moveMedia",{from:move.from,after:move.after});
                            requestsSent++;
                        }catch(emitError){
                            finish(new Error("moveMedia emit failed for move "+(bi+1)+" of batch "+failedBatch+": "+String(emitError&&emitError.message||emitError)));
                        }
                    });
                    }catch(waitError){moveWaitError=waitError;}
                    if(moveWaitError){
                        var reconciled=await fetchAuthoritativeAfterInterruption(expectedLive,expectedStep,failedBatch,move);
                        if(reconciled.state==="applied"){
                            expectedLive=reconciled.order.slice();
                            confirmed++;
                            v157Log("move-counted-after-interruption",String(move.from)+" -> "+String(move.after),
                                "confirmedByFreshAuthoritativePlaylist=true; confirmed="+confirmed+"; stoppingBeforeNextMove=true",expectedLive);
                            if(!saveContinuation({targetOrder:target.slice(),currentUid:current,
                                checkpointKey:snapshotKey,purpose:"V116 resumable full-shuffle target",
                                confirmedMoves:confirmed,verifiedBatches:verified,updatedAt:new Date().toISOString()})){
                                throw new Error("The interrupted move was found applied on the server, but the continuation record could not be updated. Stop and inspect the live queue; no retry was made.");
                            }
                            throw new Error("SOCKET INTERRUPTION RECONCILED: the server playlist proves this move was applied. It was counted once, and the script stopped before another move. Reopen the preview and continue only after reviewing the queue.");
                        }
                        if(reconciled.state==="not-applied"){
                            throw new Error("SOCKET INTERRUPTION RECONCILED: the authoritative server playlist is unchanged, so this move was not applied. The request was not resent. Reopen the preview to continue safely.");
                        }
                        throw new Error("SOCKET INTERRUPTION: the authoritative server playlist matches neither the previous nor expected order. The move result is indeterminate. No retry or further move was sent.");
                    }
                    if(!socketStableForRun()){
                        var postAckReconciliation=await fetchAuthoritativeAfterInterruption(expectedLive,expectedStep,failedBatch,move);
                        if(postAckReconciliation.state==="applied"){
                            expectedLive=postAckReconciliation.order.slice();
                            confirmed++;
                            v157Log("move-counted-after-reconnect-ack",String(move.from)+" -> "+String(move.after),
                                "freshAuthoritativePlaylistMatchesExpectedStep=true; confirmed="+confirmed+"; stoppingBeforeNextMove=true",expectedLive);
                            if(!saveContinuation({targetOrder:target.slice(),currentUid:current,
                                checkpointKey:snapshotKey,purpose:"V116 resumable full-shuffle target",
                                confirmedMoves:confirmed,verifiedBatches:verified,updatedAt:new Date().toISOString()})){
                                throw new Error("The move was found applied after reconnection, but the continuation record could not be updated. Stop and inspect the queue; no retry was made.");
                            }
                            throw new Error("SOCKET RECONNECTION RECONCILED: the authoritative server playlist proves the move was applied. It was counted once, and the script stopped before another move. Review the queue before continuing.");
                        }
                        if(postAckReconciliation.state==="not-applied")
                            throw new Error("SOCKET RECONNECTION RECONCILED: the authoritative server playlist is unchanged. The move was not applied, and no retry was made. Reopen the preview to continue safely.");
                        throw new Error("SOCKET RECONNECTION: the authoritative playlist matches neither the previous nor expected order. The move result is indeterminate. No retry or further move was sent.");
                    }
                    var v167PlaybackAfter=String(currentUid());
                    v157Log("v167-playback-after-confirmation",String(move.from)+" -> "+String(move.after),"before="+v167PlaybackBefore+"; after="+v167PlaybackAfter+"; events="+JSON.stringify(v167PlaybackEvents),fullQueueOrder());
                    // V180: settle and count the acknowledged move before any playback replan.
                    var browserDeadline=Date.now()+15000,browserVerified=false;
                    while(Date.now()<browserDeadline){
                        var actionQueueAfter=window.PL_ACTION_QUEUE||null;
                        var browserIdle=!actionQueueAfter||(!actionQueueAfter._lock&&(!actionQueueAfter._q||actionQueueAfter._q.length===0));
                        var browserOrder=fullQueueOrder().map(String);
                        if(browserIdle&&exactOrderMatches(browserOrder,expectedStep)){
                            browserVerified=true;
                            break;
                        }
                        await new Promise(function(res){window.setTimeout(res,50);});
                    }
                    if(!browserVerified)
                        throw new Error("CyTube confirmed move "+(bi+1)+" of batch "+failedBatch+", but the browser queue did not settle to the exact expected order. No request was resent.");
                    expectedLive=expectedStep;
                    confirmed++;
                    timing.settle+=Date.now()-moveStarted;
                    if(!v127OneMoveMode&&!v165TenMoveTestMode){
                        adjustPacing(Date.now()-moveStarted);
                    }
                    v157Log("browser-queue-verified",String(move.from)+" -> "+String(move.after),
                        "exactExpectedOrder=true; confirmed="+confirmed,expectedLive);
                    progress();
                    if(control.phase!=="running"&&!control.controlled)await dbn228SafeBoundary();
                }
                if(!exactOrderMatches(expectedLive,expectedAfter))
                    throw new Error("The server-confirmed move sequence did not produce the expected complete batch order. No later batches were sent.");
                if(String(currentUid())!==current){await replanForPlayback();continue shufflePass;}
                // V176: each individual move already required CyTube's moveVideo
                // acknowledgement and an exact settled browser-queue match. Do not
                // requestPlaylist after every batch: CyTube rate-limits that event.
                // Defer one authoritative full-order request until the run is finished.
                if(!exactOrderMatches(fullQueueOrder().map(String),expectedAfter))
                    throw new Error("The browser queue no longer matches the fully confirmed batch order. No later batch was sent.");
                expectedLive=expectedAfter;verified++;
                v157Log("batch-verified","","batch="+failedBatch+"; verified="+verified+
                    "; moveVideo acknowledgements and exact browser order confirmed; authoritative full-order check deferred until run end; fingerprint="+v157Fingerprint(expectedLive),expectedLive);
                if(!saveContinuation({targetOrder:target.slice(),currentUid:current,
                    checkpointKey:snapshotKey,purpose:"V116 resumable full-shuffle target",
                    confirmedMoves:confirmed,verifiedBatches:verified,updatedAt:new Date().toISOString()})){
                    throw new Error("Could not update the saved continuation checkpoint after batch "+failedBatch+". Stopping before another batch.");
                }
                progress();
                if(v127OneMoveMode||v165TenMoveTestMode) break;
            }
            if(control.phase!=="running"&&!control.controlled)await dbn228SafeBoundary();
            if(String(currentUid())!==current){await replanForPlayback();continue shufflePass;}
            break shufflePass;
            }
            dbn228Phase(control,"verifying");
            updateTimerDisplay();
            if(!exactOrderMatches(fullQueueOrder().map(String),target)){
                throw new Error("Final active-video or complete browser-queue verification failed before authoritative server verification.");
            }
            // One rate-limit-aware authoritative refresh validates the entire final
            // playlist, rather than issuing a throttled request after every batch.
            var finalStarted=Date.now();
            var finalAuthoritativeOrder=await fetchAuthoritativeBatchOrder(target,"final",target);
            timing.final+=Date.now()-finalStarted;
            if(!exactOrderMatches(finalAuthoritativeOrder,target))
                throw new Error("The final authoritative server playlist does not exactly match the complete shuffle target. The shuffle is not marked complete.");
            expectedLive=finalAuthoritativeOrder.slice();
            v157Log("final-authoritative-playlist-verified","",
                "completeTargetMatchesServer=true; entries="+finalAuthoritativeOrder.length+
                "; fingerprint="+v157Fingerprint(finalAuthoritativeOrder),finalAuthoritativeOrder);
            if(v127OneMoveMode||v165TenMoveTestMode){
                var testReport=[
                    "DBN CONTROLLED SHUFFLE TEST COMPLETE",
                    "Channel: "+channelName(),
                    "Test type: "+(v127OneMoveMode?"exactly one move":"exactly one batch of 10 moves"),
                    "Move requests sent: "+requestsSent,
                    "Server moveVideo confirmations: "+confirmed,
                    "Exact browser order checks: "+confirmed,
                    "Final authoritative playlist matches expected order: true",
                    "Current playing UID unchanged: "+(String(currentUid())===current),
                    "Original V116 checkpoint preserved: true",
                    "No automatic retries performed."
                ].join("\n");
                dbn184Publish(testReport);
                return;
            }
            saveContinuation({targetOrder:target.slice(),currentUid:current,
                checkpointKey:snapshotKey,purpose:"V116 resumable full-shuffle target",
                completed:true,completedAt:new Date().toISOString(),confirmedMoves:confirmed,verifiedBatches:verified});
            v157Log("operation-complete","","confirmed="+confirmed+"; batches="+verified+"; target="+v157Fingerprint(target),target);
            var report=[
                "DBN FULL BROADCAST SHUFFLE SUCCEEDED",
                "Channel: "+channelName(),
                "Move requests sent this run: "+requestsSent,
                "Server-confirmed moves this run: "+confirmed,
                "Verified batches this run: "+verified+"/"+batchCount,
                "Full playlist entries: "+expectedLive.length,
                "Final queue exactly matches target: true",
                "Current playing UID: "+String(currentUid()),
                "Playback recoveries: "+replans,
                "Minimum pacing reached (ms): "+minPace,
                "Pacing policy: V201 ("+floor+"–2000 ms; 10 fast confirmations per acceleration; verified playback restart >=500 ms)",
                "Speed mode: "+speedMode,
                "Pacing requested / actual seconds: "+(paceStats.requested/1000).toFixed(1)+" / "+(paceStats.actual/1000).toFixed(1),
                "Timer overshoot seconds: "+((paceStats.actual-paceStats.requested)/1000).toFixed(1)+"; max single overshoot ms: "+paceStats.maxOvershoot,
                "Confirmation latency counts (<=350 / 351–1000 / >1000 ms): "+paceStats.fast+" / "+paceStats.slow+" / "+paceStats.severe,
                "Pacing slowdowns / accelerations: "+paceStats.slowdowns+" / "+paceStats.accelerations,
                "Requested pacing histogram (ms: waits): "+JSON.stringify(paceStats.buckets),
                "Net additional moves from playback replans: "+planDelta,
                "Initial V182 planner moves: "+legacyCount,
                "Initial V183 optimized moves: "+initialOptimizedCount,
                "Pacing wait seconds: "+(timing.pace/1000).toFixed(1),
                "Move confirmation and browser settling seconds: "+(timing.settle/1000).toFixed(1),
                "Playback recovery seconds: "+(timing.recovery/1000).toFixed(1),
                "Playback recovery cooldown seconds (included above): "+(timing.recoveryCooldown/1000).toFixed(1),
                "Playback recovery details: "+(recoveryDetails.length?"\n"+recoveryDetails.join("\n"):"none"),
                "Final verification seconds: "+(timing.final/1000).toFixed(1),
                "Paused seconds: "+(dbn228PausedMs(control)/1000).toFixed(1),
                "Other run overhead seconds: "+((Date.now()-started-dbn228PausedMs(control)-timing.pace-timing.settle-timing.recovery-timing.final)/1000).toFixed(1),
                "Active UID protected at each move dispatch: true",
                "Original V116 checkpoint preserved: true",
                "Elapsed seconds: "+((Date.now()-started)/1000).toFixed(1),
                "No automatic retries performed."
            ].join("\n");
            status("Full broadcast shuffle complete • all batches verified");
            dbn184Publish(report);
            return true;
        }catch(e){
            if(control.userStopped){
                dbn228ResumeChannel=control.channel;
                v157Log("operator-stopped","","confirmed="+confirmed+"; verified="+verified,expectedLive);
                status("STOPPED BY ADMINISTRATOR • "+confirmed+" moves saved • select Resume to continue");
                dbn184Publish("DBN SHUFFLE STOPPED BY ADMINISTRATOR\nChannel: "+channelName()+
                    "\nServer-confirmed moves this run: "+confirmed+" / "+plannedTotal+
                    "\nVerified batches: "+verified+" / "+batchCount+
                    "\nCheckpoint and target preserved. No further moves sent.\nUse Resume or RESUME SAVED SHUFFLE to verify the queue and continue.",false);
                timersEl.querySelector(".dbn-bs-eta").textContent="Stopped";
                return false;
            }
            runFailed=true;
            if(timersEl)timersEl.querySelector(".dbn-bs-failed-progress").textContent="Failed batches: "+(failedBatch>verified?1:0);
            v157Log("operation-stopped","",String(e&&e.message||e)+"; confirmed="+confirmed+"; verified="+verified+"; requestsSent="+requestsSent,fullQueueOrder());
            var report=[
                "DBN FULL BROADCAST SHUFFLE STOPPED",
                "Reason: "+String(e&&e.message||e),
                "Server-confirmed moves this run: "+confirmed,
                "Verified batches this run: "+verified,
                "Failed/current batch: "+failedBatch,
                "Current playing UID: "+String(currentUid()),
                "Current queue index of active UID: "+fullQueueOrder().map(String).indexOf(String(currentUid())),
                "Live queue entries: "+fullQueueOrder().length,
                "Original V116 checkpoint preserved: "+!!getStore(snapshotKey),
                "Pending target preserved: "+!!getStore(pendingKey),
                "Move requests sent this run: "+requestsSent,
                "No automatic retries performed.",
                "No later batches were sent after the failure.",
                "V127 socket timeline:",
                v127Trace.length?v127Trace.join("\\n"):"No socket trace captured.",
                "Final socket: connected="+String(!!(window.socket&&window.socket.connected))+", id="+String(window.socket&&window.socket.id||"none")+", engineId="+String(window.socket&&window.socket.io&&window.socket.io.engine&&window.socket.io.engine.id||"none")+", transport="+String(window.socket&&window.socket.io&&window.socket.io.engine&&window.socket.io.engine.transport&&window.socket.io.engine.transport.name||"none"),
                "If playback advanced, reopen the preview and click Continue again to protect the new active video."
            ].join("\n");
            var failureReason=String(e&&e.message||e);
            var failureNotice=[
                "DBN SHUFFLE STOPPED SAFELY",
                "Reason: "+failureReason,
                "Moves confirmed: "+confirmed,
                "Batches verified: "+verified+" / "+batchCount,
                "Batch at stop: "+(failedBatch||"preflight"),
                "Move requests sent: "+requestsSent,
                "The saved recovery checkpoint was preserved.",
                "No automatic retries were performed."
            ].join("\n");
            status("STOPPED • "+failureReason.slice(0,150)+" • "+confirmed+" moves • "+verified+" batches");
            dbn184Publish(failureNotice+"\n\n"+report);
        }finally{
            if(timerInterval)window.clearInterval(timerInterval);
            if(timersEl){timersEl.style.display="grid";}
            v127TraceHandlers.forEach(function(item){try{if(item.eventName==="__onAny"&&typeof item.target.offAny==="function")item.target.offAny(item.handler);else if(item.eventName==="__onAnyOutgoing"&&typeof item.target.offAnyOutgoing==="function")item.target.offAnyOutgoing(item.handler);else if(typeof item.target.off==="function")item.target.off(item.eventName,item.handler);else if(typeof item.target.removeListener==="function")item.target.removeListener(item.eventName,item.handler);}catch(e){}});
            if(jqueryFx)jqueryFx.off=oldFx;
            applying=false;diagnosticRunning=false;v127OneMoveMode=false;v165TenMoveTestMode=false;
            if(applyButton){
                applyButton.disabled=false;
                applyButton.textContent="CONTINUE FULL SHUFFLE FROM CHECKPOINT";
            }
            updateUndoButton();
        }
    }

    function renderPlan(p) {
        var modal = createModal(), stats = modal.querySelector(".dbn-bs-stats");
        var list = modal.querySelector(".dbn-bs-list-wrap");
        var warning = modal.querySelector(".dbn-bs-warning");
        var apply = modal.querySelector(".dbn-bs-apply");
        var savedOverrides = overrides();
        dbn242SyncCutoff(modal,p.commercialSeconds);
        var previousListScroll=list.scrollTop;
        stats.innerHTML = "";
        [
            [p.source.length,"VIDEOS TO SHUFFLE"],
            [p.programs.length,"PROGRAMS"],
            [p.commercials.length,"COMMERCIALS"],
            [p.currentIndex,"ENTRIES BEFORE CURRENT — ALSO SHUFFLED"],
            [1,"CURRENT VIDEO EXCLUDED FROM MOVES"],
            [p.order.length,"PROPOSED SHUFFLE ORDER"]
        ].forEach(function (pair) {
            var box = document.createElement("div"), strong = document.createElement("strong");
            box.className = "dbn-bs-stat"; strong.textContent = pair[0];
            box.appendChild(strong); box.appendChild(document.createTextNode(pair[1])); stats.appendChild(box);
        });
        warning.style.display = p.warning ? "block" : "none";
        warning.textContent = p.warning || "";
        list.innerHTML = "";
        var intro = document.createElement("div");
        intro.style.cssText = "padding:4px 2px 9px;color:#c9aaaa;font-size:11px";
        intro.textContent = "Proposed order • all entries except the playing video • duration and classification beside each title";
        list.appendChild(intro);
        p.order.forEach(function (item, index) {
            var row = document.createElement("div");
            row.className = "dbn-bs-row";
            var num = document.createElement("div"); num.className = "dbn-bs-index";
            num.textContent = (index + 1) + (index >= p.currentIndex ? " • " : ". "); row.appendChild(num);
            var title = document.createElement("div"); title.className = "dbn-bs-name";
            title.textContent = item.title; title.title = item.title;
            var manualChoice = savedOverrides[mediaKey(item)];
            var automaticKind = classification(item, {}, p.commercialSeconds);
            var displayedKind = manualChoice === "program" || manualChoice === "commercial" ? manualChoice : automaticKind;
            var detection = document.createElement("span");
            detection.className = "dbn-bs-detection is-" + displayedKind;
            detection.textContent = manualChoice === "program" || manualChoice === "commercial"
                ? "AUTO: " + automaticKind.toUpperCase() + "  •  OVERRIDE: " + manualChoice.toUpperCase()
                : "AUTO DETECTED: " + automaticKind.toUpperCase();
            title.appendChild(detection);
            row.appendChild(title);
            var duration = document.createElement("div"); duration.className = "dbn-bs-duration";
            duration.textContent = timeText(item.duration); row.appendChild(duration);
            var select = document.createElement("select"); select.className = "dbn-bs-kind";
            [["auto","AUTO DETECT"],["program","PROGRAM"],["commercial","COMMERCIAL"]].forEach(function (o) {
                var option = document.createElement("option"); option.value = o[0];
                option.textContent = o[1]; select.appendChild(option);
            });
            select.value = manualChoice || "auto";
            select.addEventListener("change", function () {
                if(!allowed()||applying||diagnosticRunning||dbn181PreflightBusy||dbn198Busy||dbn228Run){select.value=manualChoice||"auto";return;}
                saveOverride(item, select.value);
                try {
                    plan = makePlan(upcomingSnapshot());
                    renderPlan(plan);
                    status("Classification saved for this video • preview recalculated");
                } catch (e) { status(e.message); }
            });
            row.appendChild(select); list.appendChild(row);
        });
        list.scrollTop=previousListScroll;
        apply.disabled = false;
        modal.querySelector(".dbn-bs-fresh").disabled=false;
        apply.textContent = "APPLY REVIEWED PROGRAM / COMMERCIAL ORDER";
        modal.querySelector(".dbn-bs-rebase-target").disabled = false;
        updateUndoButton();
        status("All-except-current preview ready • current video protected");
    }
    async function openPreview() {
        if (!allowed()) {
            alert("This private tool is available only to channel administrators with playlist-move permission.");
            return;
        }
        if(dbn228Run){showModal();dbn228RenderControls();return;}
        if (applying || diagnosticRunning || dbn181PreflightBusy) return;
        try {
            if (dbn195Marker()) {
                await dbn195Hydrate();
                if (!allowed()) return;
                alert("V195 ACTIVE CHECKPOINT RESTORED AND VERIFIED. No playlist moves sent. Your saved target is available for independent resume verification.");
            }
            var snapshot = upcomingSnapshot();
            if (!snapshot.upcoming.length) {
                alert("There are no upcoming videos to shuffle. The currently playing video was left untouched.");
                return;
            }
            plan = makePlan(snapshot);
            renderPlan(plan);
            showModal();
        } catch (e) { alert(e.message || "Unable to analyze the playlist."); }
    }
    function fullQueueOrder() {
        if(!window.jQuery)return [];
        var $=window.jQuery,order=[];
        $("#queue > li.queue_entry").each(function(){var uid=$(this).data("uid");if(uid!==undefined&&uid!==null)order.push(String(uid));});
        return order;
    }
    function immediatelyAfter(from, after) {
        var order = fullQueueOrder();
        if (String(after) === "prepend") return order.length > 0 && order[0] === String(from);
        var a = order.indexOf(String(from)), b = order.indexOf(String(after));
        return a >= 0 && b >= 0 && a === b + 1;
    }
    function waitForMove(from, after, expectedCurrent) {
        return new Promise(function (resolve) {
            var start = Date.now();
            var timer = window.setInterval(function () {
                if (currentUid() !== String(expectedCurrent)) {
                    clearInterval(timer); resolve(false); return;
                }
                if (immediatelyAfter(from, after)) {
                    clearInterval(timer); resolve(true); return;
                }
                if (Date.now() - start > C.moveTimeout) {
                    clearInterval(timer); resolve(false);
                }
            }, 100);
        });
    }

    function waitForPrefix(expectedPrefix, expectedCurrent) {
        return new Promise(function (resolve) {
            var start = Date.now();
            var timer = window.setInterval(function () {
                if (currentUid() !== String(expectedCurrent)) {
                    clearInterval(timer); resolve(false); return;
                }
                var actual = fullQueueOrder();
                var matches = expectedPrefix.length <= actual.length &&
                    expectedPrefix.every(function (uid, index) {
                        return actual[index] === String(uid);
                    });
                if (matches) {
                    clearInterval(timer); resolve(true); return;
                }
                if (Date.now() - start > C.moveTimeout) {
                    clearInterval(timer); resolve(false);
                }
            }, 100);
        });
    }
    function buildMovePlan(initialOrder, targetOrder) {
        var initial = initialOrder.map(String), target = targetOrder.map(String);
        if (initial.length !== target.length) throw new Error("The current queue and proposed order contain different numbers of entries.");
        if (new Set(initial).size !== initial.length || new Set(target).size !== target.length) throw new Error("Duplicate UIDs were detected. No queue moves were planned.");
        var available = new Set(initial);
        for (var i = 0; i < target.length; i++) if (!available.has(target[i])) throw new Error("The proposed order contains a UID that is not in the live queue: " + target[i]);
        var simulated = initial.slice(), moves = [], anchor = "prepend";
        for (var j = 0; j < target.length; j++) {
            var uid = target[j], fromIndex = simulated.indexOf(uid);
            var anchorIndex = anchor === "prepend" ? -1 : simulated.indexOf(String(anchor));
            var alreadyPlaced = anchor === "prepend" ? fromIndex === 0 : fromIndex >= 0 && anchorIndex >= 0 && fromIndex === anchorIndex + 1;
            if (!alreadyPlaced) {
                var fromNumber = Number(uid), afterNumber = anchor === "prepend" ? "prepend" : Number(anchor);
                if (!Number.isSafeInteger(fromNumber) || (afterNumber !== "prepend" && !Number.isSafeInteger(afterNumber))) throw new Error("A queue UID is not a safe numeric CyTube UID. No moves were sent.");
                if (fromIndex < 0) throw new Error("The move planner could not find UID " + uid + ".");
                moves.push({uid:uid,from:fromNumber,after:afterNumber});
                simulated.splice(fromIndex,1);
                if (anchor === "prepend") simulated.unshift(uid);
                else {
                    anchorIndex = simulated.indexOf(String(anchor));
                    if (anchorIndex < 0) throw new Error("The move planner lost anchor UID " + anchor + ".");
                    simulated.splice(anchorIndex+1,0,uid);
                }
            }
            anchor=uid;
        }
        if (simulated.some(function(uid,index){return uid!==target[index];})) throw new Error("The simulated move plan did not produce the complete proposed order. No moves were sent.");
        return moves;
    }

    // V183: retain a longest common subsequence constrained to include the active UID.
    // Each remaining UID needs at most one move. Simulate the complete plan before dispatch.
    function buildMovePlanProtectingCurrent(initialOrder, targetOrder, protectedUid) {
        var initial=initialOrder.map(String), target=targetOrder.map(String), fixed=String(protectedUid);
        var positions=new Map(initial.map(function(uid,i){return [uid,i];}));
        if(initial.length!==target.length||positions.size!==initial.length||new Set(target).size!==target.length||target.some(function(uid){return !positions.has(uid);})||!positions.has(fixed)||!target.includes(fixed))throw new Error("Invalid UID sets for protected move planning.");
        var fixedPosition=positions.get(fixed), targetFixed=target.indexOf(fixed), keep=new Set([fixed]);
        function retainLIS(items){
            var tails=[], tailIndex=[], previous=new Array(items.length).fill(-1);
            items.forEach(function(uid,i){
                var value=positions.get(uid),lo=0,hi=tails.length;
                while(lo<hi){var mid=(lo+hi)>>1;if(tails[mid]<value)lo=mid+1;else hi=mid;}
                if(lo>0)previous[i]=tailIndex[lo-1];
                tails[lo]=value;tailIndex[lo]=i;
            });
            for(var i=tailIndex[tails.length-1];i!==undefined&&i>=0;i=previous[i])keep.add(items[i]);
        }
        retainLIS(target.slice(0,targetFixed).filter(function(uid){return positions.get(uid)<fixedPosition;}));
        retainLIS(target.slice(targetFixed+1).filter(function(uid){return positions.get(uid)>fixedPosition;}));
        var simulated=initial.slice(),moves=[],anchor="prepend";
        target.forEach(function(uid){
            if(!keep.has(uid)){
                var fromIndex=simulated.indexOf(uid),anchorIndex=anchor==="prepend"?-1:simulated.indexOf(anchor);
                if(fromIndex!==anchorIndex+1){
                    var from=Number(uid),after=anchor==="prepend"?anchor:Number(anchor);
                    if(!Number.isSafeInteger(from)||(after!=="prepend"&&!Number.isSafeInteger(after)))throw new Error("Unsafe numeric UID in optimized plan.");
                    moves.push({uid:uid,from:from,after:after});
                    simulated.splice(fromIndex,1);
                    simulated.splice(anchor==="prepend"?0:simulated.indexOf(anchor)+1,0,uid);
                }
            }
            anchor=uid;
        });
        if(!exactOrderMatches(simulated,target)||moves.some(function(m){return m.uid===fixed;}))throw new Error("Optimized move plan failed simulation. No moves sent.");
        return moves;
    }

    function dbn183LegacyProtectedPlan(initialOrder, targetOrder, protectedUid) {
        var initial = initialOrder.map(String), target = targetOrder.map(String), fixed = String(protectedUid);
        if (initial.length !== target.length) throw new Error("The current queue and proposed order contain different numbers of entries.");
        if (new Set(initial).size !== initial.length || new Set(target).size !== target.length) throw new Error("Duplicate UIDs were detected. No queue moves were planned.");
        if (initial.filter(function(uid){return uid===fixed;}).length !== 1 ||
            target.filter(function(uid){return uid===fixed;}).length !== 1) {
            throw new Error("The protected current UID must appear exactly once in both orders.");
        }
        var available = new Set(initial);
        for (var i=0;i<target.length;i++) if(!available.has(target[i])) throw new Error("The proposed order contains a UID that is not in the live queue: "+target[i]);
        var simulated=initial.slice(), moves=[], anchor="prepend";
        for(var j=0;j<target.length;j++){
            var uid=target[j];
            if(uid===fixed){ anchor=fixed; continue; }
            var fromIndex=simulated.indexOf(uid);
            var anchorIndex=anchor==="prepend"?-1:simulated.indexOf(String(anchor));
            var alreadyPlaced=anchor==="prepend"?fromIndex===0:
                fromIndex>=0&&anchorIndex>=0&&fromIndex===anchorIndex+1;
            if(!alreadyPlaced){
                var fromNumber=Number(uid),afterNumber=anchor==="prepend"?"prepend":Number(anchor);
                if(!Number.isSafeInteger(fromNumber)||(afterNumber!=="prepend"&&!Number.isSafeInteger(afterNumber))) throw new Error("A queue UID is not a safe numeric CyTube UID. No moves were sent.");
                if(fromIndex<0)throw new Error("The move planner could not find UID "+uid+".");
                moves.push({uid:uid,from:fromNumber,after:afterNumber});
                simulated.splice(fromIndex,1);
                if(anchor==="prepend")simulated.unshift(uid);
                else {
                    anchorIndex=simulated.indexOf(String(anchor));
                    if(anchorIndex<0)throw new Error("The move planner lost protected/current anchor UID "+anchor+".");
                    simulated.splice(anchorIndex+1,0,uid);
                }
            }
            anchor=uid;
        }
        if(simulated.some(function(uid,index){return uid!==target[index];})) throw new Error("The protected-current move plan did not produce the complete proposed order. No moves were sent.");
        if(moves.some(function(move){return String(move.uid)===fixed;})) throw new Error("Safety check failed: the current video appeared as a moved item.");
        return moves;
    }

    function exactOrderMatches(actual, expected) {
        return actual.length===expected.length && expected.every(function(uid,index){return actual[index]===String(uid);});
    }

    async function applyOrder(targetOrder, expectedCurrent, expectedStartOrder, operationLabel) {
        throw new Error("V111 is read-only. applyOrder is hard-disabled; no moveMedia requests can be sent.");
        var sock=window.socket;
        if(!sock||!sock.connected||typeof sock.emit!=="function"||typeof sock.on!=="function") throw new Error("CyTube's main socket is not connected or cannot receive server confirmations. No moves were sent.");
        if(!allowed()) throw new Error("Playlist-move permission is unavailable. No moves were sent.");
        if(currentUid()!==String(expectedCurrent)) throw new Error("The currently playing video changed before queue moves began. No moves were sent.");
        var actionQueue=window.PL_ACTION_QUEUE||null;
        if(actionQueue&&(actionQueue._lock||(actionQueue._q&&actionQueue._q.length))) throw new Error("CyTube's browser playlist action queue is busy. Wait until it settles and retry from a fresh preview.");
        var initialOrder=fullQueueOrder();
        if(expectedStartOrder&&!exactOrderMatches(initialOrder,expectedStartOrder)) throw new Error("The live queue changed after confirmation. No moves were sent; generate a fresh preview.");
        var moves=buildMovePlan(initialOrder,targetOrder),batchSize=10,batchCount=Math.ceil(moves.length/batchSize);
        if(!moves.length) return {moveRequests:0,batches:0,queueCount:initialOrder.length,finalOrder:initialOrder};
        var jqueryFx=window.jQuery&&window.jQuery.fx,previousFxOff=jqueryFx?jqueryFx.off:undefined;
        var totalServerConfirmed=0,completedBatches=0,expectedLive=initialOrder.slice(),failedBatch=0;
        var operationStartedAt=Date.now();
        function progressDuration(seconds){
            seconds=Math.max(0,Math.ceil(seconds));
            var hours=Math.floor(seconds/3600),minutes=Math.floor((seconds%3600)/60),secs=seconds%60;
            return hours ? hours+":"+String(minutes).padStart(2,"0")+":"+String(secs).padStart(2,"0")
                : minutes+":"+String(secs).padStart(2,"0");
        }
        function progressStatus(phase){
            var elapsed=Math.max(0.001,(Date.now()-operationStartedAt)/1000);
            var rate=totalServerConfirmed/elapsed;
            var remaining=Math.max(0,moves.length-totalServerConfirmed);
            var eta=rate>0?progressDuration(remaining/rate):"calculating";
            status(operationLabel+" • "+phase+" • "+totalServerConfirmed+"/"+moves.length+
                " confirmed • "+completedBatches+"/"+batchCount+" batches verified • elapsed "+
                progressDuration(elapsed)+" • ETA "+eta);
        }

        function removeListener(name,handler){
            if(typeof sock.off==="function")sock.off(name,handler);
            else if(typeof sock.removeListener==="function")sock.removeListener(name,handler);
        }
        function waitForServerBatch(batch,batchNumber){
            return new Promise(function(resolve){
                var received=0,settled=false,timer=null,unexpected=null;
                function finish(result){
                    if(settled)return;settled=true;if(timer)window.clearTimeout(timer);
                    removeListener("moveVideo",onMoveVideo);
                    resolve({result:result,received:received,unexpected:unexpected});
                }
                function onMoveVideo(data){
                    var expected=batch[received];
                    if(!data||data.from===undefined||data.after===undefined)return;
                    if(!expected){unexpected={from:String(data.from),after:String(data.after)};finish("extra-server-move");return;}
                    if(String(data.from)===String(expected.from)&&String(data.after)===String(expected.after)){
                        received++;progressStatus("batch "+batchNumber+"/"+batchCount+" • server confirmed "+received+"/"+batch.length);
                        if(received===batch.length)finish("confirmed");return;
                    }
                    unexpected={expected:{from:expected.from,after:expected.after},received:{from:String(data.from),after:String(data.after)}};
                    finish("unexpected-server-move");
                }
                sock.on("moveVideo",onMoveVideo);
                timer=window.setTimeout(function(){finish("server-confirmation-timeout");},45000);
                try{batch.forEach(function(move){sock.emit("moveMedia",{from:move.from,after:move.after});});}
                catch(e){unexpected={error:e&&e.message?e.message:String(e)};finish("socket-emit-error");}
            });
        }
        function waitForExactQueue(expectedOrder,current,timeoutMs){
            return new Promise(function(resolve){
                var started=Date.now(),timer=window.setInterval(function(){
                    if(currentUid()!==String(current)){window.clearInterval(timer);resolve("current-video-changed");return;}
                    var actual=fullQueueOrder(),q=window.PL_ACTION_QUEUE||null;
                    var idle=!q||(!q._lock&&(!q._q||q._q.length===0));
                    if(idle&&exactOrderMatches(actual,expectedOrder)){window.clearInterval(timer);resolve("confirmed");return;}
                    if(Date.now()-started>=timeoutMs){window.clearInterval(timer);resolve(idle?"complete-order-not-confirmed":"browser-action-queue-not-idle");}
                },100);
            });
        }

        try{
            if(jqueryFx)jqueryFx.off=true;
            for(var offset=0;offset<moves.length;offset+=batchSize){
                var batchNumber=Math.floor(offset/batchSize)+1,batch=moves.slice(offset,offset+batchSize);failedBatch=batchNumber;
                if(!allowed())throw new Error("Playlist-move permission was lost before batch "+batchNumber+".");
                if(!sock.connected)throw new Error("CyTube disconnected before batch "+batchNumber+".");
                if(currentUid()!==String(expectedCurrent))throw new Error("The currently playing video changed before batch "+batchNumber+".");
                if(!exactOrderMatches(fullQueueOrder(),expectedLive))throw new Error("The complete live queue changed before batch "+batchNumber+". No further moves were sent; inspect the queue before retrying.");
                status(operationLabel+" batch "+batchNumber+"/"+batchCount+" • sending "+batch.length+" move requests...");
                var serverResult=await waitForServerBatch(batch,batchNumber);
                totalServerConfirmed+=serverResult.received;
                if(serverResult.result!=="confirmed")throw new Error("Stopped in batch "+batchNumber+". CyTube confirmed "+serverResult.received+" of "+batch.length+" moves. Result: "+serverResult.result+". Unexpected event: "+(serverResult.unexpected?JSON.stringify(serverResult.unexpected):"none")+". Do not retry until the queue has been inspected.");
                batch.forEach(function(move){
                    var oldIndex=expectedLive.indexOf(String(move.uid));
                    if(oldIndex<0)throw new Error("Confirmed move UID "+move.uid+" disappeared from the expected queue.");
                    expectedLive.splice(oldIndex,1);
                    if(move.after==="prepend")expectedLive.unshift(String(move.uid));
                    else{
                        var afterIndex=expectedLive.indexOf(String(move.after));
                        if(afterIndex<0)throw new Error("Confirmed move anchor UID "+move.after+" disappeared.");
                        expectedLive.splice(afterIndex+1,0,String(move.uid));
                    }
                });
                var domResult=await waitForExactQueue(expectedLive,expectedCurrent,60000);
                if(domResult!=="confirmed")throw new Error("CyTube confirmed all "+batch.length+" server moves in batch "+batchNumber+", but the complete browser queue did not pass verification. Result: "+domResult+". No later batches were sent.");
                completedBatches++;
                progressStatus("progress");
            }
            if(currentUid()!==String(expectedCurrent)||!exactOrderMatches(fullQueueOrder(),targetOrder.map(String)))throw new Error("Final full-queue verification failed after the last batch.");
            var finalQueue=window.PL_ACTION_QUEUE||null;
            if(finalQueue&&(finalQueue._lock||(finalQueue._q&&finalQueue._q.length)))throw new Error("The final browser playlist action queue is not idle.");
            return {moveRequests:totalServerConfirmed,batches:completedBatches,queueCount:expectedLive.length,finalOrder:expectedLive.slice(),elapsedMs:Date.now()-operationStartedAt};
        }catch(error){
            error.dbnDetails={failedBatch:failedBatch,serverConfirmedMoves:totalServerConfirmed,verifiedBatches:completedBatches,totalBatches:batchCount,currentUid:currentUid(),liveQueueCount:fullQueueOrder().length,first15LiveUids:fullQueueOrder().slice(0,15)};
            throw error;
        }finally{if(jqueryFx)jqueryFx.off=previousFxOff;}
    }

    async function applyPlan(){
        alert("V111 is read-only. Live shuffle is disabled and no moveMedia requests can be sent.");
        return;
        if(applying||!plan)return;
        if(!allowed()){alert("Administrator playlist permission is required.");return;}
        var reviewedPlan=plan;
        var fresh;
        try{fresh=upcomingSnapshot();}catch(e){alert(e.message);return;}
        var previewOrder=reviewedPlan.source.map(function(item){return String(item.uid);});
        var freshOrder=fresh.upcoming.map(function(item){return String(item.uid);});
        if(fresh.currentUid!==String(reviewedPlan.currentUid)||!exactOrderMatches(freshOrder,previewOrder)){
            alert("The currently playing video or upcoming queue changed after the preview. Nothing was moved. Close this preview and generate a fresh one.");
            status("Preview is stale • live queue unchanged");return;
        }
        if(reviewedPlan.order.length!==freshOrder.length){
            alert("The reviewed plan does not contain every upcoming entry. No moves were sent.");return;
        }
        var targetOrder=reviewedPlan.order.map(function(item){return String(item.uid);}),moves;
        try{moves=buildMovePlan(freshOrder,targetOrder);}catch(e){alert(e.message);return;}
        if(!moves.length){
            window.prompt("DBN V110 SHUFFLE — NO MOVES NEEDED:","The proposed broadcast order is already the live queue order. No socket requests were sent.");
            return;
        }
        var batchSize=10,batchCount=Math.ceil(moves.length/batchSize);
        var confirmation=[
            "APPLY THE REVIEWED DBN BROADCAST SHUFFLE?","",
            "Upcoming videos: "+freshOrder.length,
            "Programs: "+reviewedPlan.programs.length,
            "Commercials detected: "+reviewedPlan.commercials.length,
            "Move requests required: "+moves.length,
            "Server-confirmed batches: "+batchCount+" of up to "+batchSize+" moves","",
            reviewedPlan.warning ? "COUNT IMBALANCE WARNING:" : "PROGRAM / COMMERCIAL COUNTS:",
            reviewedPlan.warning || "The detected counts permit the planned program-first distribution.",
            "",
            "The proposed order is the one displayed in the preview.",
            "Every move must be confirmed by CyTube's server.",
            "The entire browser queue must match after each batch before the next is sent.",
            "The currently playing video will not be moved.",
            "A V110 pre-shuffle snapshot will be saved for the protected UNDO SHUFFLE operation.",
            "No automatic retries will be performed.",
            "Progress will show confirmed moves, verified batches, elapsed time and estimated time remaining.","",
            "Keep this page open and do not manually edit the queue while it runs.","",
            "Proceed with the live shuffle?"
        ].join("\n");
        if(!window.confirm(confirmation))return;
        if(currentUid()!==String(fresh.currentUid)||!exactOrderMatches(fullQueueOrder(),freshOrder)||!allowed()||!window.socket||!window.socket.connected){
            alert("The queue, current video, connection, or permission changed during confirmation. No moves were sent.");
            status("Preflight changed • nothing was moved");return;
        }
        var q=window.PL_ACTION_QUEUE||null;
        if(q&&(q._lock||(q._q&&q._q.length))){
            alert("CyTube's browser playlist action queue became busy. No moves were sent.");return;
        }
        var snapshot={order:freshOrder.slice(),currentUid:fresh.currentUid,createdAt:new Date().toISOString(),purpose:"V110 pre-shuffle snapshot"};
        if(!setStore(C.undoPrefix+channelName(),JSON.stringify(snapshot))){
            alert("Could not save the V110 pre-shuffle snapshot in this browser. No queue changes were made.");return;
        }
        undoSnapshot=snapshot;applying=true;plan=null;
        var modal=createModal(),applyButton=modal.querySelector(".dbn-bs-apply");
        var undoButton=modal.querySelector(".dbn-bs-undo"),closeButton=modal.querySelector(".dbn-bs-close");
        applyButton.disabled=true;applyButton.textContent="SHUFFLE IN PROGRESS...";
        undoButton.disabled=true;closeButton.disabled=true;
        modal.querySelectorAll(".dbn-bs-kind").forEach(function(select){select.disabled=true;});
        status("Starting server-verified shuffle • "+moves.length+" moves • elapsed 0:00 • ETA calculating");
        try{
            var result=await applyOrder(targetOrder,fresh.currentUid,freshOrder,"Shuffle");
            status("Broadcast shuffle complete • all server and full-queue checks passed.");
            window.prompt("DBN V111 READ-ONLY DIAGNOSTIC SUCCEEDED — press Ctrl+A, then Ctrl+C to copy:",[
                "DBN V110 INTELLIGENT SHUFFLE SUCCEEDED",
                "Server-confirmed move requests: "+result.moveRequests,
                "Verified batches: "+result.batches+"/"+batchCount,
                "Upcoming queue entries: "+result.queueCount,
                "Final queue exactly matches reviewed preview: true",
                "Browser playlist action queue idle: true",
                "Currently playing UID before/after: "+fresh.currentUid+" / "+String(currentUid()),
                "V110 pre-shuffle snapshot saved: true",
                "Elapsed time: "+(Math.round(result.elapsedMs/1000))+" seconds",
                "No automatic retries were performed."
            ].join("\n"));
        }catch(e){
            status("Shuffle stopped • inspect the live queue before any further action.");
            var d=e&&e.dbnDetails?e.dbnDetails:{};
            window.prompt("DBN V110 INTELLIGENT SHUFFLE STOPPED — press Ctrl+A, then Ctrl+C to copy:",[
                "DBN V110 INTELLIGENT SHUFFLE STOPPED",
                "Failure: "+(e&&e.message?e.message:String(e)),
                "Failed/current batch: "+(d.failedBatch||"preflight"),
                "Server-confirmed moves: "+(d.serverConfirmedMoves||0),
                "Verified batches: "+(d.verifiedBatches||0)+"/"+(d.totalBatches||batchCount),
                "Upcoming queue entries now: "+(d.liveQueueCount||fullQueueOrder().length),
                "First 15 live UIDs now: "+((d.first15LiveUids||fullQueueOrder().slice(0,15)).join(", ")),
                "Current UID at stop: "+String(currentUid()),
                "V110 pre-shuffle snapshot preserved: true",
                "No automatic retries were performed.",
                "Do not start another shuffle until the queue has been inspected. If the queue is stable and matches the expected current state, use the protected UNDO SHUFFLE control to restore the saved order."
            ].join("\n"));
        }finally{
            applying=false;closeButton.disabled=false;applyButton.disabled=true;
            applyButton.textContent="CLOSE AND GENERATE A NEW PREVIEW";updateUndoButton();
        }
    }

    async function undo(){
        alert("V111 is read-only. Undo is disabled and no moveMedia requests can be sent.");
        return;
        if(applying||diagnosticRunning)return;
        if(!allowed()){alert("Administrator playlist permission is required to restore the prior queue order.");return;}
        var saved=readUndo();
        if(!saved||!Array.isArray(saved.order)||!saved.order.length){alert("No saved pre-shuffle queue order is available.");return;}
        var beforeCurrent=currentUid();
        if(beforeCurrent===null){alert("CyTube has not identified the currently playing video. No moves were sent.");return;}
        var before=fullQueueOrder();
        if(!before.length||new Set(before).size!==before.length){alert("The live queue is empty or contains duplicate UIDs. Restore was blocked.");return;}
        var savedOrder=saved.order.map(String);
        if(new Set(savedOrder).size!==savedOrder.length){alert("The saved pre-shuffle snapshot contains duplicate UIDs. Restore was blocked.");return;}
        var currentSet=new Set(before),target=savedOrder.filter(function(uid){return currentSet.has(uid);});
        before.forEach(function(uid){if(target.indexOf(uid)===-1)target.push(uid);});
        var moves;
        try{moves=buildMovePlan(before,target);}catch(e){alert(e.message);return;}
        if(!moves.length){window.prompt("DBN V110 UNDO — NO MOVES NEEDED:","The live upcoming queue already matches the saved pre-shuffle order for all remaining videos. No socket requests were sent.");return;}
        var batchCount=Math.ceil(moves.length/10);
        if(!window.confirm([
            "RESTORE THE SAVED PRE-SHUFFLE ORDER?","","Live upcoming videos: "+before.length,
            "Saved videos still present: "+savedOrder.filter(function(uid){return currentSet.has(uid);}).length,
            "Additional live videos to preserve at the end: "+before.filter(function(uid){return savedOrder.indexOf(uid)===-1;}).length,
            "Move requests required: "+moves.length,"Server-confirmed batches: "+batchCount,"",
            "This does not touch the currently playing video.",
            "Every move requires a CyTube server confirmation and a full browser-queue check.",
            "No automatic retries will be performed.","","Proceed with restoring the prior order?"
        ].join("\n")))return;
        if(currentUid()!==String(beforeCurrent)||!exactOrderMatches(fullQueueOrder(),before)||!allowed()||!window.socket||!window.socket.connected){
            alert("The queue, current video, connection, or permission changed during confirmation. No moves were sent.");return;
        }
        applying=true;
        var modal=document.getElementById(C.modal),undoButton=modal?modal.querySelector(".dbn-bs-undo"):null;
        var applyButton=modal?modal.querySelector(".dbn-bs-apply"):null,closeButton=modal?modal.querySelector(".dbn-bs-close"):null;
        if(undoButton)undoButton.disabled=true;if(applyButton)applyButton.disabled=true;if(closeButton)closeButton.disabled=true;
        status("Restoring the saved pre-shuffle order...");
        try{
            var result=await applyOrder(target,beforeCurrent,before,"Undo");
            status("Prior queue order restored • all server and full-queue checks passed.");
            window.prompt("DBN V110 UNDO SUCCEEDED — press Ctrl+A, then Ctrl+C to copy:",[
                "DBN V110 UNDO SUCCEEDED","Server-confirmed move requests: "+result.moveRequests,
                "Verified batches: "+result.batches+"/"+result.batches,"Upcoming queue entries: "+result.queueCount,
                "Final queue matches saved pre-shuffle order for all saved videos still present: true",
                "Newer live videos preserved at end: "+before.filter(function(uid){return savedOrder.indexOf(uid)===-1;}).length,
                "Currently playing UID before/after: "+beforeCurrent+" / "+String(currentUid()),
                "Saved pre-shuffle snapshot preserved: true","No automatic retries were performed."
            ].join("\n"));
        }catch(e){
            status("Undo stopped • inspect the live queue before any further action.");
            var d=e&&e.dbnDetails?e.dbnDetails:{};
            window.prompt("DBN V110 UNDO STOPPED — press Ctrl+A, then Ctrl+C to copy:",[
                "DBN V110 UNDO STOPPED","Failure: "+(e&&e.message?e.message:String(e)),
                "Failed/current batch: "+(d.failedBatch||"preflight"),"Server-confirmed moves: "+(d.serverConfirmedMoves||0),
                "Verified batches: "+(d.verifiedBatches||0)+"/"+(d.totalBatches||batchCount),
                "Upcoming queue entries now: "+(d.liveQueueCount||fullQueueOrder().length),
                "First 15 live UIDs now: "+((d.first15LiveUids||fullQueueOrder().slice(0,15)).join(", ")),
                "Current UID at stop: "+String(currentUid()),"Saved pre-shuffle snapshot preserved: true",
                "No automatic retries were performed. Inspect before retrying."
            ].join("\n"));
        }finally{
            applying=false;if(closeButton)closeButton.disabled=false;
            if(applyButton){applyButton.disabled=!plan;
                applyButton.textContent=plan?"APPLY REVIEWED SHUFFLE (SERVER-VERIFIED BATCH 10)":"CLOSE AND GENERATE A NEW PREVIEW";}
            updateUndoButton();
        }
    }

    async function runProtectedRecoveryPreviewV104() {
        if (diagnosticRunning) return;
        if (!allowed()) { alert("Administrator playlist permission is required."); return; }
        var sock = window.socket, saved = readUndo(), currentAtStart = currentUid();
        if (!sock || !sock.connected || typeof sock.emit !== "function" || typeof sock.on !== "function") { alert("CyTube's main socket is not connected."); return; }
        if (!saved || !Array.isArray(saved.order) || !saved.order.length) { alert("The saved pre-shuffle snapshot is unavailable. No changes were made."); return; }
        if (currentAtStart === null) { alert("CyTube has not identified the current video."); return; }
        diagnosticRunning = true;
        try {
            function removeListener(n,h) { if (typeof sock.off === "function") sock.off(n,h); else if (typeof sock.removeListener === "function") sock.removeListener(n,h); }
            var payload = null, attempts = 0, lastError = null;
            while (attempts < 3 && payload === null) {
                attempts++;
                if (window.socket !== sock || !sock.connected) throw new Error("CyTube disconnected before playlist request " + attempts + ".");
                try {
                    payload = await new Promise(function(resolve,reject) {
                        var done = false, timer = null;
                        function finish(err,data) { if(done)return; done=true; if(timer)window.clearTimeout(timer); removeListener("playlist",onPlaylist); if(err)reject(err); else resolve(data); }
                        function onPlaylist(data) { finish(null,data); }
                        sock.on("playlist",onPlaylist);
                        timer = window.setTimeout(function(){ finish(new Error("No playlist response during attempt " + attempts + " of 3 (15 seconds).")); },15000);
                        try { markDbnPlaylistRequest(); sock.emit("requestPlaylist"); } catch(e) { finish(e); }
                    });
                } catch(e) { lastError=e; if(attempts===3)throw e; await new Promise(function(resolve){window.setTimeout(resolve,500);}); }
            }
            if (payload === null) throw lastError || new Error("No server playlist response after three attempts.");
            var entries = Array.isArray(payload) ? payload : (payload && Array.isArray(payload.playlist) ? payload.playlist : (payload && Array.isArray(payload.queue) ? payload.queue : (payload && Array.isArray(payload.items) ? payload.items : null)));
            if (!entries) throw new Error("Server response did not contain a readable playlist array.");
            var server = entries.map(function(x){return x && x.uid != null ? String(x.uid) : null;}).filter(function(x){return x !== null;});
            var live = fullQueueOrder().map(String), target = saved.order.map(String), current = String(currentAtStart);
            var aq = window.PL_ACTION_QUEUE || null, idle = !aq || (!aq._lock && (!aq._q || aq._q.length === 0));
            if (currentUid() !== current) throw new Error("Current video changed during inspection.");
            if (!idle) throw new Error("Browser playlist action queue is busy.");
            if (!exactOrderMatches(server,live)) throw new Error("Server playlist and browser queue do not exactly match.");
            if (new Set(server).size !== server.length || new Set(target).size !== target.length) throw new Error("Duplicate UIDs detected.");
            if (server.length !== target.length) throw new Error("Live queue and saved snapshot have different entry counts.");
            var set = new Set(server);
            for (var i=0;i<target.length;i++) if (!set.has(target[i])) throw new Error("Saved UID " + target[i] + " is missing from the live queue.");
            var ti=target.indexOf(current), li=live.indexOf(current);
            if (ti<0 || li<0 || target.filter(function(x){return x===current;}).length!==1 || live.filter(function(x){return x===current;}).length!==1) throw new Error("Current UID is missing or duplicated.");
            // Playback may have advanced since the snapshot. A different current index is
            // expected and is repaired by moving other entries around the protected active UID.
            var activeMatches=0, activeClass=false, activeTitle="not found";
            if (window.jQuery) {
                window.jQuery("#queue > li.queue_entry").each(function(){
                    var $li=window.jQuery(this);
                    if (String($li.data("uid"))===current) {
                        activeMatches++;
                        activeClass=$li.hasClass("queue_active");
                        activeTitle=String(($li.data("media")||{}).title||$li.find(".qe_title").text()||"unknown");
                    }
                });
            }
            // PL_CURRENT and the unique UID in the live/server queue are the authoritative
            // identity checks. The queue_active CSS class is informational only: CyTube may
            // add/remove it asynchronously while playback and playlist DOM updates settle.
            if (live.filter(function(x){return x===current;}).length!==1 ||
                server.filter(function(x){return x===current;}).length!==1 ||
                currentUid()!==current) {
                throw new Error("The current UID is not uniquely present in both live and server queues, or playback changed. Protected recovery blocked.");
            }
            var simulated=live.slice(), moves=[];
            function putFirst(uid) {
                if (uid===current) throw new Error("Current video cannot be a move source.");
                var ix=simulated.indexOf(uid); if(ix<0)throw new Error("Missing prefix UID "+uid+".");
                if(ix===0)return;
                var n=Number(uid); if(!Number.isSafeInteger(n))throw new Error("Invalid numeric UID "+uid+".");
                moves.push({uid:uid,from:n,after:"prepend"}); simulated.splice(ix,1); simulated.unshift(uid);
            }
            function putAfter(uid,anchor) {
                if (uid===current) throw new Error("Current video cannot be a move source.");
                var ix=simulated.indexOf(uid), ai=simulated.indexOf(anchor);
                if(ix<0||ai<0)throw new Error("Missing suffix UID or anchor.");
                if(ix===ai+1)return;
                var n=Number(uid), a=Number(anchor); if(!Number.isSafeInteger(n)||!Number.isSafeInteger(a))throw new Error("Invalid numeric UID or anchor.");
                moves.push({uid:uid,from:n,after:a}); simulated.splice(ix,1); ai=simulated.indexOf(anchor); simulated.splice(ai+1,0,uid);
            }
            for (var p=ti-1;p>=0;p--) putFirst(target[p]);
            var anchor=current;
            for (var j=ti+1;j<target.length;j++) { putAfter(target[j],anchor); anchor=target[j]; }
            if (!exactOrderMatches(simulated,target)) throw new Error("Move simulation did not reproduce the saved order.");
            if (moves.some(function(m){return String(m.from)===current || m.uid===current;})) throw new Error("Current video was included as a move source.");
            if (currentUid()!==current || !exactOrderMatches(fullQueueOrder(),live)) throw new Error("Queue or current video changed during calculation.");
            var out=[
                "DBN V104 PROTECTED RECOVERY PREVIEW — READ ONLY",
                "Channel: "+channelName(),"Live server entries: "+server.length,"Saved snapshot entries: "+target.length,
                "Server and browser exactly match: true","Saved and live UID sets exactly match: true","Duplicate UIDs: 0",
                "Current playing UID: "+current,"Current title: "+activeTitle,
                "Current UID uniquely present in live/server queues: true",
                "Current queue_active CSS marker observed: "+activeClass,
                "Current queue_active DOM matches: "+activeMatches,
                "Current UID index in live queue before recovery: "+li,
                "Current UID index in saved target: "+ti,
                "Current index difference (saved minus live): "+(ti-li),
                "Current video is never a move source: true",
                "Current item is repositioned only by moving other entries around it: true",
                "Current index after simulated recovery: "+ti,
                "Planned move requests: "+moves.length,
                "Prefix moves to prepend: "+moves.filter(function(m){return m.after==="prepend";}).length,
                "Suffix moves anchored after current: "+moves.filter(function(m){return m.after!=="prepend";}).length,
                "Current UID used as a move source: false","Simulated final order exactly matches saved snapshot: true",
                "Playlist request attempts: "+attempts,"Browser action queue idle: true",
                "Read-only: true; moveMedia requests sent: 0","No queue changes were made."
            ];
            if(moves.length){out.push("First 10 moves: "+JSON.stringify(moves.slice(0,10).map(function(m){return {from:m.from,after:m.after};})));out.push("Last 5 moves: "+JSON.stringify(moves.slice(-5).map(function(m){return {from:m.from,after:m.after};})));}
            window.prompt("DBN V104 PROTECTED RECOVERY PREVIEW — press Ctrl+A, then Ctrl+C to copy:",out.join("\n"));
        } catch(e) {
            window.prompt("DBN V104 PROTECTED RECOVERY PREVIEW BLOCKED — press Ctrl+A, then Ctrl+C to copy:","DBN V104 PROTECTED RECOVERY PREVIEW BLOCKED\nReason: "+(e&&e.message?e.message:String(e))+"\nRead-only: true; moveMedia requests sent: 0\nNo queue changes were made.");
        } finally { diagnosticRunning=false; updateUndoButton(); }
    }


    async function runRecoveryStateDiagnosticV104() {
        if (diagnosticRunning) return;
        if (!allowed()) { alert("Administrator playlist permission is required to inspect the queue."); return; }
        var sock=window.socket;
        if (!sock || !sock.connected || typeof sock.emit!=="function" || typeof sock.on!=="function") {
            alert("CyTube's main socket is not connected. No diagnostic request was sent."); return;
        }
        diagnosticRunning=true;
        status("Read-only recovery state inspection • requesting server playlist...");
        function removeListener(name,handler) {
            if (typeof sock.off==="function") sock.off(name,handler);
            else if (typeof sock.removeListener==="function") sock.removeListener(name,handler);
        }
        try {
            var payload=null,lastError=null,attempts=0;
            while(attempts<3 && payload===null) {
                attempts++;
                if(window.socket!==sock || !sock.connected) throw new Error("CyTube disconnected during the diagnostic.");
                try {
                    payload=await new Promise(function(resolve,reject){
                        var done=false,timer=null;
                        function finish(err,data){
                            if(done)return;done=true;
                            if(timer)window.clearTimeout(timer);
                            removeListener("playlist",onPlaylist);
                            if(err)reject(err);else resolve(data);
                        }
                        function onPlaylist(data){finish(null,data);}
                        sock.on("playlist",onPlaylist);
                        timer=window.setTimeout(function(){finish(new Error("No server playlist response on attempt "+attempts+" of 3."));},15000);
                        try{markDbnPlaylistRequest(); sock.emit("requestPlaylist");}catch(e){finish(e);}
                    });
                } catch(e) {
                    lastError=e;
                    if(attempts===3)throw e;
                    await new Promise(function(resolve){window.setTimeout(resolve,400);});
                }
            }
            if(payload===null)throw lastError||new Error("No server playlist response after three attempts.");
            var entries=Array.isArray(payload)?payload:(payload&&Array.isArray(payload.playlist)?payload.playlist:(payload&&Array.isArray(payload.queue)?payload.queue:(payload&&Array.isArray(payload.items)?payload.items:null)));
            if(!entries)throw new Error("Server response did not contain a readable playlist array.");
            var server=entries.map(function(x){return x&&x.uid!=null?String(x.uid):null;}).filter(function(x){return x!==null;});
            var live=fullQueueOrder().map(String);
            var saved=readUndo(),savedOrder=saved&&Array.isArray(saved.order)?saved.order.map(String):[];
            var checkpointKey=C.undoPrefix+channelName()+":protected-recovery-v101-checkpoint";
            var checkpointRaw=getStore(checkpointKey),checkpoint=null,checkpointOrder=[];
            try{checkpoint=checkpointRaw?JSON.parse(checkpointRaw):null;if(checkpoint&&Array.isArray(checkpoint.order))checkpointOrder=checkpoint.order.map(String);}catch(e){}
            function orderDiff(a,b){
                var n=Math.min(a.length,b.length),first=-1,count=0;
                for(var i=0;i<n;i++)if(a[i]!==b[i]){if(first<0)first=i;count++;}
                if(a.length!==b.length){if(first<0)first=n;count+=Math.abs(a.length-b.length);}
                return {first:first,count:count};
            }
            function missingFrom(a,b){var set=new Set(b);return a.filter(function(x){return !set.has(x);});}
            function duplicates(a){return a.length-new Set(a).size;}
            var sb=orderDiff(server,live),ls=orderDiff(live,savedOrder),lc=orderDiff(live,checkpointOrder);
            var current=currentUid(),title="not found",activeCount=0,activeClass=false;
            if(window.jQuery&&current!==null){
                window.jQuery("#queue > li.queue_entry").each(function(){
                    var $li=window.jQuery(this);
                    if(String($li.data("uid"))===String(current)){
                        activeCount++;activeClass=$li.hasClass("queue_active");
                        title=String(($li.data("media")||{}).title||$li.find(".qe_title").text()||"unknown");
                    }
                });
            }
            var q=window.PL_ACTION_QUEUE||null,idle=!q||(!q._lock&&(!q._q||q._q.length===0));
            var out=[
                "DBN V104 READ-ONLY RECOVERY STATE DIAGNOSTIC",
                "Channel: "+channelName(),
                "Live server entries: "+server.length,
                "Browser queue entries: "+live.length,
                "Server and browser exactly match: "+(sb.count===0),
                "Server/browser first mismatch index: "+sb.first,
                "Server/browser total positions that differ: "+sb.count,
                "Saved original snapshot entries: "+savedOrder.length,
                "Saved original snapshot exists: "+!!(saved&&savedOrder.length),
                "Live vs original snapshot first mismatch index: "+ls.first,
                "Live vs original snapshot total positions that differ: "+ls.count,
                "Live UIDs missing from original snapshot: "+missingFrom(live,savedOrder).length,
                "Original snapshot UIDs missing from live: "+missingFrom(savedOrder,live).length,
                "Original snapshot duplicate UIDs: "+duplicates(savedOrder),
                "V101 pre-recovery checkpoint exists: "+!!(checkpoint&&checkpointOrder.length),
                "V101 checkpoint entries: "+checkpointOrder.length,
                "Live vs V101 checkpoint first mismatch index: "+lc.first,
                "Live vs V101 checkpoint total positions that differ: "+lc.count,
                "Current playing UID: "+String(current),
                "Current title: "+title,
                "Current UID positions server/browser/snapshot/checkpoint: "+[
                    server.indexOf(String(current)),live.indexOf(String(current)),savedOrder.indexOf(String(current)),checkpointOrder.indexOf(String(current))
                ].join(" / "),
                "Current UID occurrences in browser queue: "+live.filter(function(x){return x===String(current);}).length,
                "Current queue_active DOM matches: "+activeCount,
                "Current queue_active CSS marker observed: "+activeClass,
                "Server duplicate UIDs: "+duplicates(server),
                "Browser duplicate UIDs: "+duplicates(live),
                "Browser playlist action queue idle: "+idle,
                "Playlist response attempts: "+attempts,
                "Read-only: true; moveMedia requests sent: 0",
                "No queue changes were made."
            ];
            out.push("Server first 12 UIDs: "+server.slice(0,12).join(", "));
            out.push("Browser first 12 UIDs: "+live.slice(0,12).join(", "));
            out.push("Snapshot first 12 UIDs: "+savedOrder.slice(0,12).join(", "));
            if(checkpointOrder.length)out.push("Checkpoint first 12 UIDs: "+checkpointOrder.slice(0,12).join(", "));
            window.prompt("DBN V104 READ-ONLY RECOVERY STATE DIAGNOSTIC — press Ctrl+A, then Ctrl+C to copy:",out.join("\n"));
        } catch(e) {
            window.prompt("DBN V104 DIAGNOSTIC BLOCKED — press Ctrl+A, then Ctrl+C to copy:",
                "DBN V104 DIAGNOSTIC BLOCKED\nReason: "+(e&&e.message?e.message:String(e))+"\nRead-only: true; moveMedia requests sent: 0\nNo queue changes were made.");
        } finally {
            diagnosticRunning=false;
            updateUndoButton();
        }
    }

    async function runV116CheckpointDiagnosticV119() {
        if (diagnosticRunning) return;
        if (!allowed()) { alert("Administrator playlist permission is required. No diagnostic was run."); return; }
        var sock=window.socket;
        if (!sock || !sock.connected || typeof sock.emit!=="function" || typeof sock.on!=="function") {
            alert("CyTube's main socket is not connected. No diagnostic request was sent."); return;
        }
        diagnosticRunning=true;
        status("Read-only queue inspection • retrieving server playlist and saved recovery data...");
        function removeListener(name,handler) {
            if(typeof sock.off==="function")sock.off(name,handler);
            else if(typeof sock.removeListener==="function")sock.removeListener(name,handler);
        }
        function parseStored(key) { try { return JSON.parse(getStore(key)||"null"); } catch(e) { return null; } }
        function uidArray(value) { return Array.isArray(value)?value.filter(function(x){return x!==null&&x!==undefined;}).map(String):[]; }
        function duplicates(a) { return a.length-new Set(a).size; }
        function orderDiff(a,b) {
            var n=Math.min(a.length,b.length),first=-1,count=0;
            for(var i=0;i<n;i++)if(a[i]!==b[i]){if(first<0)first=i;count++;}
            if(a.length!==b.length){if(first<0)first=n;count+=Math.abs(a.length-b.length);}
            return {first:first,count:count};
        }
        function setDiffCount(a,b) {
            var bs=new Set(b),as=new Set(a),missing=0,extra=0;
            a.forEach(function(x){if(!bs.has(x))missing++;});
            b.forEach(function(x){if(!as.has(x))extra++;});
            return {missing:missing,extra:extra};
        }
        try {
            var name=channelName();
            var checkpointKey=C.undoPrefix+canonicalStorageChannelName()+":v116-first-batch-checkpoint";
            var pendingKey=C.undoPrefix+canonicalStorageChannelName()+":v116-pending-target";
            var checkpoint=parseStored(checkpointKey),pending=parseStored(pendingKey);
            var checkpointOrder=uidArray(checkpoint&&checkpoint.order);
            var checkpointTarget=uidArray(checkpoint&&checkpoint.targetOrder);
            var pendingTarget=uidArray(pending&&pending.targetOrder);
            var server=[],serverError="";
            try {
                var payload=await new Promise(function(resolve,reject){
                    var done=false,timer=null;
                    function finish(err,data){
                        if(done)return;done=true;
                        if(timer)window.clearTimeout(timer);
                        removeListener("playlist",onPlaylist);
                        if(err)reject(err);else resolve(data);
                    }
                    function onPlaylist(data){finish(null,data);}
                    sock.on("playlist",onPlaylist);
                    timer=window.setTimeout(function(){finish(new Error("No server playlist response within 15 seconds."));},15000);
                    try{markDbnPlaylistRequest(); sock.emit("requestPlaylist");}catch(e){finish(e);}
                });
                if(window.socket!==sock||!sock.connected) throw new Error("CyTube disconnected during server playlist retrieval.");
                var entries=Array.isArray(payload)?payload:(payload&&Array.isArray(payload.playlist)?payload.playlist:(payload&&Array.isArray(payload.queue)?payload.queue:(payload&&Array.isArray(payload.items)?payload.items:null)));
                if(!entries) throw new Error("Server response did not contain a readable playlist array.");
                server=entries.map(function(x){return x&&x.uid!=null?String(x.uid):null;}).filter(function(x){return x!==null;});
            } catch(serverErr) {
                serverError=serverErr&&serverErr.message?serverErr.message:String(serverErr);
            }
            var live=fullQueueOrder().map(String),active=currentUid(),activeText=String(active);
            var sb=server.length?orderDiff(server,live):null;
            // V123: retain a short-lived, in-memory copy of the just-verified authoritative server order.
            // Resume may reuse it only on the same channel/socket and only if the browser order is unchanged.
            if(server.length && sb && sb.count===0 && server.length===live.length) {
                window.__DBN_V123_AUTHORITATIVE_PLAYLIST_CACHE__={
                    at:Date.now(),channel:name,socket:sock,order:server.slice()
                };
            } else {
                window.__DBN_V123_AUTHORITATIVE_PLAYLIST_CACHE__=null;
            }
            var cpVsLive=orderDiff(checkpointOrder,live),pendingVsLive=orderDiff(pendingTarget,live);
            var cpSet=server.length?setDiffCount(checkpointOrder,server):setDiffCount(checkpointOrder,live);
            var ptSet=server.length?setDiffCount(pendingTarget,server):setDiffCount(pendingTarget,live);
            var q=window.PL_ACTION_QUEUE||null,idle=!q||(!q._lock&&(!q._q||q._q.length===0));
            var checks=[
                !!checkpoint&&checkpointOrder.length>0,!!pending&&pendingTarget.length>0,
                checkpointOrder.length===live.length,pendingTarget.length===live.length,
                duplicates(checkpointOrder)===0,duplicates(pendingTarget)===0,duplicates(live)===0,
                cpSet.missing===0&&cpSet.extra===0,ptSet.missing===0&&ptSet.extra===0,
                active!==null&&live.filter(function(x){return x===activeText;}).length===1,
                pendingTarget.filter(function(x){return x===activeText;}).length===1,
                !server.length||sb.count===0,idle
            ];
            var out=[
                "DBN V121 READ-ONLY QUEUE DIAGNOSTIC","Channel: "+name,
                "V116 checkpoint exists: "+!!checkpoint,"V116 checkpoint entries: "+checkpointOrder.length,
                "V116 checkpoint purpose: "+String(checkpoint&&checkpoint.purpose||"not recorded"),
                "V116 checkpoint created: "+String(checkpoint&&checkpoint.createdAt||"not recorded"),
                "V116 checkpoint saved active UID: "+String(checkpoint&&checkpoint.currentUid),
                "V116 checkpoint saved active index: "+String(checkpoint&&checkpoint.currentIndex),
                "V116 checkpoint target entries: "+checkpointTarget.length,
                "V116 pending target exists: "+!!pending,"V116 pending target entries: "+pendingTarget.length,
                "Pending target purpose: "+String(pending&&pending.purpose||"not recorded"),
                "Pending target checkpoint key matches: "+String(!!pending&&pending.checkpointKey===checkpointKey),
                "Live server entries: "+(server.length||"UNAVAILABLE"),
                "Server retrieval error: "+(serverError||"none"),
                "Browser queue entries: "+live.length,
                "Server and browser exactly match: "+(server.length?(sb.count===0):"NOT CHECKED — server response unavailable"),
                "Server/browser positions differing: "+(server.length?sb.count:"NOT CHECKED"),
                "Checkpoint UID set missing/extra vs comparison queue: "+cpSet.missing+" / "+cpSet.extra,
                "Pending target UID set missing/extra vs comparison queue: "+ptSet.missing+" / "+ptSet.extra,
                "Checkpoint vs live browser order differences: "+cpVsLive.count,
                "Pending target vs live browser order differences: "+pendingVsLive.count,
                "Duplicate UIDs checkpoint/pending/server/browser: "+[duplicates(checkpointOrder),duplicates(pendingTarget),duplicates(server),duplicates(live)].join(" / "),
                "Current playing UID now: "+activeText,
                "Current UID positions server/browser/checkpoint/pending: "+[server.length?server.indexOf(activeText):"unavailable",live.indexOf(activeText),checkpointOrder.indexOf(activeText),pendingTarget.indexOf(activeText)].join(" / "),
                "Current UID saved by V116: "+String(pending&&pending.currentUid),
                "Browser playlist action queue idle: "+idle,
                "Integrity checks passed: "+checks.filter(Boolean).length+" / "+checks.length,
                "Read-only: true; moveMedia requests sent: 0","No checkpoint or pending-target records were changed.",
                "No queue changes were made.","Server first 12 UIDs: "+(server.length?server.slice(0,12).join(", "):"unavailable"),
                "Checkpoint first 12 UIDs: "+checkpointOrder.slice(0,12).join(", "),
                "Pending target first 12 UIDs: "+pendingTarget.slice(0,12).join(", "),
                "Browser first 12 UIDs: "+live.slice(0,12).join(", ")
            ];
            window.prompt("DBN V121 READ-ONLY QUEUE DIAGNOSTIC — press Ctrl+A, then Ctrl+C to copy:",out.join("\n"));
        } catch(e) {
            window.prompt("DBN V121 DIAGNOSTIC ERROR — press Ctrl+A, then Ctrl+C to copy:",
                "DBN V121 DIAGNOSTIC ERROR\nReason: "+(e&&e.message?e.message:String(e))+"\nRead-only: true; moveMedia requests sent: 0\nNo checkpoint, pending-target, or queue changes were made.");
        } finally { diagnosticRunning=false; updateUndoButton(); }
    }

    async function runReadOnlyServerSequenceDiagnosticV145() {
        if (diagnosticRunning || applying) {
            alert("A shuffle operation is active. No V145 diagnostic was run.");
            return;
        }
        diagnosticRunning = true;
        var sock = window.socket, name = channelName(), started = Date.now();
        var responseReceived = false;
        try {
            if (!sock || !sock.connected || typeof sock.emit !== "function" || typeof sock.on !== "function")
                throw new Error("CyTube's main socket is not connected. No request was sent.");

            function ids(value) {
                return Array.isArray(value) ? value.filter(function(x){return x!==null&&x!==undefined;}).map(String) : [];
            }
            function diff(a,b) {
                var n=Math.min(a.length,b.length), first=-1, count=0;
                for(var i=0;i<n;i++) if(a[i]!==b[i]) { if(first<0)first=i; count++; }
                if(a.length!==b.length) { if(first<0)first=n; count+=Math.abs(a.length-b.length); }
                return {first:first,count:count};
            }
            function setDiff(a,b) {
                var sa=new Set(a), sb=new Set(b), missing=0, extra=0;
                a.forEach(function(x){if(!sb.has(x))missing++;});
                b.forEach(function(x){if(!sa.has(x))extra++;});
                return {missing:missing,extra:extra};
            }
            function dup(a) { return a.length-new Set(a).size; }
            function position(a,u) { return u===null||u===undefined?-1:a.indexOf(String(u)); }
            function compare(label,a,b,u,lines) {
                var raw=diff(a,b), ia=position(a,u), ib=position(b,u);
                var aligned=null, suffix=null;
                if(ia>=0&&ib>=0) {
                    aligned=diff(a.slice(ia).concat(a.slice(0,ia)),b.slice(ib).concat(b.slice(0,ib)));
                    suffix=diff(a.slice(ia),b.slice(ib));
                }
                var sets=setDiff(a,b);
                lines.push("",label,
                    "Exact full order match: "+String(raw.count===0),
                    "Raw positional differences / first mismatch: "+raw.count+" / "+raw.first,
                    "UID-set missing / extra: "+sets.missing+" / "+sets.extra,
                    "Current-UID positions: "+ia+" / "+ib,
                    "Playback-aligned differences: "+(aligned?aligned.count:"unavailable"),
                    "Remaining-suffix differences: "+(suffix?suffix.count:"unavailable"),
                    "Remaining suffix exact match: "+(suffix?String(suffix.count===0):"unavailable"));
            }

            var checkpointKey=C.undoPrefix+canonicalStorageChannelName()+":v116-first-batch-checkpoint";
            var pendingKey=C.undoPrefix+canonicalStorageChannelName()+":v116-pending-target";
            var checkpoint=null,pending=null,cpError="",pendingError="";
            try { checkpoint=JSON.parse(getStore(checkpointKey)||"null"); } catch(e){cpError=String(e&&e.message||e);}
            try { pending=JSON.parse(getStore(pendingKey)||"null"); } catch(e){pendingError=String(e&&e.message||e);}
            var original=ids(checkpoint&&checkpoint.order);
            var checkpointTarget=ids(checkpoint&&checkpoint.targetOrder);
            var pendingTarget=ids(pending&&pending.targetOrder);
            var beforeItems=queueEntries(), before=beforeItems.map(function(x){return String(x.uid);});
            if(!before.length) throw new Error("The browser queue could not be read. No data was changed.");
            var activeBefore=currentUid();
            var payload=await new Promise(function(resolve,reject){
                var done=false,timer=null;
                function cleanup(){
                    if(timer)window.clearTimeout(timer);
                    if(typeof sock.off==="function")sock.off("playlist",onPlaylist);
                    else if(typeof sock.removeListener==="function")sock.removeListener("playlist",onPlaylist);
                }
                function finish(err,data){if(done)return;done=true;cleanup();if(err)reject(err);else resolve(data);}
                function onPlaylist(data){finish(null,data);}
                sock.on("playlist",onPlaylist);
                timer=window.setTimeout(function(){finish(new Error("No server playlist response within 20 seconds."));},20000);
                try { markDbnPlaylistRequest(); sock.emit("requestPlaylist"); } catch(e) { finish(e); }
            });
            responseReceived=true;
            if(window.socket!==sock||!sock.connected) throw new Error("CyTube disconnected or replaced its socket during the read-only request.");
            var entries=Array.isArray(payload)?payload:(payload&&Array.isArray(payload.playlist)?payload.playlist:
                (payload&&Array.isArray(payload.queue)?payload.queue:(payload&&Array.isArray(payload.items)?payload.items:null)));
            if(!entries) throw new Error("The server response did not contain a recognized playlist array.");
            var server=entries.map(function(x){return x&&x.uid!=null?String(x.uid):null;}).filter(function(x){return x!==null;});
            var afterItems=queueEntries(), browser=afterItems.map(function(x){return String(x.uid);});
            var activeAfter=currentUid(), active=activeAfter==null?null:String(activeAfter);
            var lines=[
                "DBN V145 READ-ONLY ORIGINAL / SHUFFLE TARGET COMPARISON",
                "Channel: "+name,
                "Server request: requestPlaylist only",
                "Server response received: true; response time ms: "+(Date.now()-started),
                "moveMedia requests sent: 0; playlist changes requested: none",
                "Current UID start / end: "+String(activeBefore)+" / "+String(activeAfter),
                "Browser queue unchanged during request: "+String(diff(before,browser).count===0),
                "Current video unchanged during request: "+String(String(activeBefore)===String(activeAfter)),
                "Entry counts — server / browser / original checkpoint / pending target / checkpoint target: "+
                    [server.length,browser.length,original.length,pendingTarget.length,checkpointTarget.length].join(" / "),
                "Checkpoint exists / parse error: "+String(!!checkpoint)+" / "+(cpError||"none"),
                "Pending target exists / parse error: "+String(!!pending)+" / "+(pendingError||"none"),
                "Duplicate UIDs — server / browser / original / pending / checkpoint target: "+
                    [dup(server),dup(browser),dup(original),dup(pendingTarget),dup(checkpointTarget)].join(" / "),
                "Current UID positions — server / browser / original / pending / checkpoint target: "+
                    [position(server,active),position(browser,active),position(original,active),position(pendingTarget,active),position(checkpointTarget,active)].join(" / ")
            ];
            compare("SERVER vs BROWSER",server,browser,active,lines);
            compare("SERVER vs V116 ORIGINAL CHECKPOINT ORDER",server,original,active,lines);
            compare("SERVER vs V116 PENDING SHUFFLE TARGET",server,pendingTarget,active,lines);
            compare("SERVER vs V116 CHECKPOINT TARGET",server,checkpointTarget,active,lines);
            compare("PENDING TARGET vs CHECKPOINT TARGET",pendingTarget,checkpointTarget,active,lines);
            lines.push("",
                "SERVER FIRST 8 UIDs: "+server.slice(0,8).join(", "),
                "SERVER LAST 8 UIDs: "+server.slice(-8).join(", "),
                "ORIGINAL CHECKPOINT FIRST 8 UIDs: "+original.slice(0,8).join(", "),
                "PENDING TARGET FIRST 8 UIDs: "+pendingTarget.slice(0,8).join(", "),
                "CHECKPOINT TARGET FIRST 8 UIDs: "+checkpointTarget.slice(0,8).join(", "),
                "Read-only guarantee: requestPlaylist only; zero moveMedia requests; queue, checkpoint, and pending-target records not modified.");
            window.prompt("DBN V145 READ-ONLY COMPARISON — press Ctrl+A, then Ctrl+C to copy:",lines.join("\n"));
        } catch(e) {
            window.prompt("DBN V145 READ-ONLY DIAGNOSTIC ERROR — press Ctrl+A, then Ctrl+C to copy:",
                "DBN V145 READ-ONLY DIAGNOSTIC ERROR\nChannel: "+name+
                "\nServer response received: "+responseReceived+"\nReason: "+String(e&&e.message||e)+
                "\nmoveMedia requests sent: 0\nNo queue, checkpoint, or pending-target changes were made.");
        } finally {
            diagnosticRunning=false;
            updateUndoButton();
        }
    }

    function runExecutionJournalDiagnosticV157() {
        if (diagnosticRunning || applying) {
            alert("A shuffle operation is active. No V157 journal report was opened.");
            return;
        }
        var key=C.undoPrefix+canonicalStorageChannelName()+":v157-execution-journal";
        var raw=getStore(key),record=null,error="";
        try{record=raw?JSON.parse(raw):null;}catch(e){error=String(e&&e.message||e);}
        if(!record||!Array.isArray(record.events)){
            window.prompt("DBN V157 EXECUTION JOURNAL","No V157 execution journal exists yet for "+channelName()+". The next controlled one-move test will create it. No playlist or saved shuffle data was changed.");
            return;
        }
        var events=record.events.slice(-100).map(function(e){
            return [e.n,e.ms+"ms",e.type,e.move||"",e.detail||"",e.queueFingerprint||"",e.queueFirst||"",e.queueLast||""].join(" | ");
        });
        var report=[
            "DBN V157 READ-ONLY EXECUTION JOURNAL",
            "Channel: "+channelName(),
            "Journal started: "+(record.startedAt||"not recorded"),
            "Journal updated: "+(record.updatedAt||"not recorded"),
            "Events retained: "+record.events.length,
            "Storage parse error: "+(error||"none"),
            "This report reads local journal data only; it sends no socket requests and changes no records.",
            "",
            "LATEST EVENTS (oldest to newest; max 100 shown)",
            events.join("\n")
        ].join("\n");
        window.prompt("DBN V157 EXECUTION JOURNAL — press Ctrl+A, then Ctrl+C:",report);
    }

    async function runExecutionHistoryDiagnosticV147() {
        if (diagnosticRunning || applying) {
            alert("A shuffle operation is active. No V147 diagnostic was run.");
            return;
        }
        diagnosticRunning = true;
        var name=channelName(), sock=window.socket, started=Date.now(), responseReceived=false;
        try {
            if(!sock||!sock.connected||typeof sock.emit!=="function"||typeof sock.on!=="function")
                throw new Error("CyTube's main socket is not connected. No request was sent.");
            var checkpointKey=C.undoPrefix+canonicalStorageChannelName()+":v116-first-batch-checkpoint";
            var pendingKey=C.undoPrefix+canonicalStorageChannelName()+":v116-pending-target";
            var backupKey=pendingKey+":pre-v136-backup";
            function read(key){
                var raw=getStore(key),value=null,error="";
                try{value=raw?JSON.parse(raw):null;}catch(e){error=String(e&&e.message||e);}
                return {exists:!!raw,rawLength:raw?raw.length:0,value:value,error:error};
            }
            function arr(x){return Array.isArray(x)?x.map(String):[];}
            function hash(a){
                if(!a.length)return "unavailable";
                var h=2166136261,s=a.join("|");
                for(var i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}
                return ("00000000"+(h>>>0).toString(16)).slice(-8);
            }
            function diff(a,b){
                var n=Math.min(a.length,b.length),count=0,first=-1;
                for(var i=0;i<n;i++)if(a[i]!==b[i]){if(first<0)first=i;count++;}
                if(a.length!==b.length){if(first<0)first=n;count+=Math.abs(a.length-b.length);}
                return {count:count,first:first};
            }
            function duplicates(a){return a.length-new Set(a).size;}
            var cp=read(checkpointKey),pt=read(pendingKey),bk=read(backupKey);
            var cpOrder=arr(cp.value&&cp.value.order),cpTarget=arr(cp.value&&cp.value.targetOrder);
            var pending=arr(pt.value&&pt.value.targetOrder),backup=arr(bk.value&&bk.value.targetOrder);
            var before=fullQueueOrder().map(String),activeBefore=currentUid();
            var payload=await new Promise(function(resolve,reject){
                var done=false,timer=null;
                function cleanup(){
                    if(timer)window.clearTimeout(timer);
                    if(typeof sock.off==="function")sock.off("playlist",onPlaylist);
                    else if(typeof sock.removeListener==="function")sock.removeListener("playlist",onPlaylist);
                }
                function finish(err,data){if(done)return;done=true;cleanup();if(err)reject(err);else resolve(data);}
                function onPlaylist(data){finish(null,data);}
                sock.on("playlist",onPlaylist);
                timer=window.setTimeout(function(){finish(new Error("No server playlist response within 20 seconds."));},20000);
                try{markDbnPlaylistRequest(); sock.emit("requestPlaylist");}catch(e){finish(e);}
            });
            responseReceived=true;
            if(window.socket!==sock||!sock.connected)throw new Error("CyTube disconnected or replaced its socket during the read-only request.");
            var entries=Array.isArray(payload)?payload:(payload&&Array.isArray(payload.playlist)?payload.playlist:
                (payload&&Array.isArray(payload.queue)?payload.queue:(payload&&Array.isArray(payload.items)?payload.items:null)));
            if(!entries)throw new Error("Server response did not contain a recognized playlist array.");
            var server=entries.map(function(x){return x&&x.uid!=null?String(x.uid):null;}).filter(function(x){return x!==null;});
            var after=fullQueueOrder().map(String),activeAfter=currentUid();
            var p=pt.value||{},b=bk.value||{},c=cp.value||{};
            var lines=[
                "DBN V147 READ-ONLY EXECUTION HISTORY / SERVER DIAGNOSTIC",
                "Channel: "+name,
                "Server request: requestPlaylist only; response received: true; response ms: "+(Date.now()-started),
                "moveMedia requests sent: 0; storage writes/removals: 0",
                "Browser queue unchanged during request: "+(diff(before,after).count===0),
                "Current UID start / end: "+String(activeBefore)+" / "+String(activeAfter),
                "Counts — server / browser / checkpoint original / pending target / backup target: "+[server.length,after.length,cpOrder.length,pending.length,backup.length].join(" / "),
                "Duplicates — server / browser / original / pending / backup: "+[duplicates(server),duplicates(after),duplicates(cpOrder),duplicates(pending),duplicates(backup)].join(" / "),
                "Server vs browser exact order: "+(diff(server,after).count===0)+"; positional differences / first: "+diff(server,after).count+" / "+diff(server,after).first,
                "Server vs original checkpoint exact order: "+(diff(server,cpOrder).count===0)+"; differences / first: "+diff(server,cpOrder).count+" / "+diff(server,cpOrder).first,
                "Server vs pending target exact order: "+(diff(server,pending).count===0)+"; differences / first: "+diff(server,pending).count+" / "+diff(server,pending).first,
                "Pending vs backup exact order: "+(diff(pending,backup).count===0)+"; differences / first: "+diff(pending,backup).count+" / "+diff(pending,backup).first,
                "",
                "CHECKPOINT RECORD",
                "Exists / parse error / purpose: "+[cp.exists,cp.error||"none",c.purpose||"not recorded"].join(" / "),
                "Created / updated / completed / completedAt: "+[c.createdAt||"not recorded",c.updatedAt||"not recorded",c.completed===undefined?"not recorded":c.completed,c.completedAt||"not recorded"].join(" / "),
                "Checkpoint original-order fingerprint / target fingerprint: "+hash(cpOrder)+" / "+hash(cpTarget),
                "",
                "CURRENT PENDING RECORD",
                "Exists / parse error / purpose: "+[pt.exists,pt.error||"none",p.purpose||"not recorded"].join(" / "),
                "Created / updated / completed / completedAt: "+[p.createdAt||"not recorded",p.updatedAt||"not recorded",p.completed===undefined?"not recorded":p.completed,p.completedAt||"not recorded"].join(" / "),
                "Current UID / checkpoint key: "+[p.currentUid===undefined?"not recorded":p.currentUid,p.checkpointKey||"not recorded"].join(" / "),
                "Confirmed moves / verified batches: "+[p.confirmedMoves===undefined?"not recorded":p.confirmedMoves,p.verifiedBatches===undefined?"not recorded":p.verifiedBatches].join(" / "),
                "Pending target fingerprint / first 8 / last 8: "+hash(pending)+" / "+pending.slice(0,8).join(",")+" / "+pending.slice(-8).join(","),
                "",
                "PRE-V136 BACKUP RECORD",
                "Exists / purpose / completed / completedAt: "+[bk.exists,b.purpose||"not recorded",b.completed===undefined?"not recorded":b.completed,b.completedAt||"not recorded"].join(" / "),
                "Confirmed moves / verified batches: "+[b.confirmedMoves===undefined?"not recorded":b.confirmedMoves,b.verifiedBatches===undefined?"not recorded":b.verifiedBatches].join(" / "),
                "Backup target fingerprint: "+hash(backup),
                "",
                "HISTORICAL EXECUTION EVIDENCE",
                "A persisted per-move or per-batch event log: not present in these three records.",
                "The saved counters are metadata, not an independently replayable server history.",
                "A prior success popup is not retained by this script in browser storage.",
                "This diagnostic can compare the present server state and saved metadata, but cannot reconstruct the exact later event that changed the server playlist.",
                "",
                "SERVER FIRST 10 UIDs: "+server.slice(0,10).join(", "),
                "SERVER LAST 10 UIDs: "+server.slice(-10).join(", "),
                "Read-only guarantee: one requestPlaylist request; zero moveMedia requests; no queue or saved-record changes."
            ];
            window.prompt("DBN V147 READ-ONLY EXECUTION HISTORY — press Ctrl+A, then Ctrl+C:",lines.join("\n"));
        } catch(e) {
            window.prompt("DBN V147 READ-ONLY DIAGNOSTIC ERROR",
                "Channel: "+name+"\nServer response received: "+responseReceived+
                "\nReason: "+String(e&&e.message||e)+
                "\nmoveMedia requests sent: 0; storage writes/removals: 0\nNo queue or saved records were modified.");
        } finally {
            diagnosticRunning=false;
            updateUndoButton();
        }
    }

    function runSavedShuffleMetadataDiagnosticV145() {
        if (diagnosticRunning || applying) {
            alert("A shuffle operation is active. No V145 metadata diagnostic was run.");
            return;
        }
        diagnosticRunning = true;
        try {
            var name = channelName();
            var checkpointKey = C.undoPrefix + canonicalStorageChannelName() + ":v116-first-batch-checkpoint";
            var pendingKey = C.undoPrefix + canonicalStorageChannelName() + ":v116-pending-target";
            var backupKey = pendingKey + ":pre-v136-backup";
            function readRecord(key) {
                var raw = getStore(key), value = null, error = "";
                if (raw !== null && raw !== undefined && raw !== "") {
                    try { value = JSON.parse(raw); } catch (e) { error = String(e && e.message || e); }
                }
                return { exists: !!raw, rawLength: raw ? raw.length : 0, value: value || {}, error: error };
            }
            function arr(v) { return Array.isArray(v) ? v.map(String) : []; }
            function hash(a) {
                if (!a.length) return "unavailable";
                var str = a.join("|"), h = 2166136261;
                for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
                return ("00000000" + (h >>> 0).toString(16)).slice(-8);
            }
            function dup(a) { return a.length - new Set(a).size; }
            function pos(a, uid) { return uid == null ? "not recorded" : String(a.indexOf(String(uid))); }
            function summary(label, rec, isCheckpoint) {
                var v = rec.value, order = arr(isCheckpoint ? v.order : v.targetOrder);
                var target = isCheckpoint ? arr(v.targetOrder) : [];
                return [
                    "", label,
                    "Exists / raw characters / parse error: " + [rec.exists, rec.rawLength, rec.error || "none"].join(" / "),
                    "Top-level fields: " + Object.keys(v).sort().join(", "),
                    "Purpose / created / updated: " + [v.purpose || "not recorded", v.createdAt || "not recorded", v.updatedAt || "not recorded"].join(" / "),
                    "Completed / completedAt: " + [v.completed === undefined ? "not recorded" : v.completed, v.completedAt || "not recorded"].join(" / "),
                    "Current UID / current index: " + [v.currentUid === undefined ? "not recorded" : v.currentUid, v.currentIndex === undefined ? "not recorded" : v.currentIndex].join(" / "),
                    "Checkpoint key: " + (v.checkpointKey || "not recorded"),
                    "Confirmed moves / verified batches: " + [v.confirmedMoves === undefined ? "not recorded" : v.confirmedMoves, v.verifiedBatches === undefined ? "not recorded" : v.verifiedBatches].join(" / "),
                    "Order entries / duplicates / fingerprint: " + [order.length, dup(order), hash(order)].join(" / "),
                    "Order first 8 / last 8: " + order.slice(0,8).join(",") + " / " + order.slice(-8).join(",")
                ].concat(isCheckpoint ? [
                    "Checkpoint target entries / duplicates / fingerprint: " + [target.length, dup(target), hash(target)].join(" / "),
                    "Checkpoint target first 8 / last 8: " + target.slice(0,8).join(",") + " / " + target.slice(-8).join(",")
                ] : []).concat(v.sequenceAudit && typeof v.sequenceAudit === "object" ? ["Sequence audit metadata: " + JSON.stringify(v.sequenceAudit)] : []);
            }
            var cp = readRecord(checkpointKey), pt = readRecord(pendingKey), bk = readRecord(backupKey);
            var cpOrder = arr(cp.value.order), cpTarget = arr(cp.value.targetOrder);
            var pendingTarget = arr(pt.value.targetOrder), backupTarget = arr(bk.value.targetOrder);
            var uid = currentUid();
            var lines = [
                "DBN V145 COMPACT READ-ONLY SAVED SHUFFLE METADATA",
                "Channel: " + name,
                "Current playing UID: " + String(uid),
                "Read-only: true; setStore/removeStore calls: 0; moveMedia requests: 0",
                "Checkpoint / pending / backup target counts: " + [cpTarget.length,pendingTarget.length,backupTarget.length].join(" / "),
                "Checkpoint / pending / backup fingerprints: " + [hash(cpTarget),hash(pendingTarget),hash(backupTarget)].join(" / "),
                "Pending equals checkpoint target / backup: " + [
                    cpTarget.length === pendingTarget.length && hash(cpTarget) === hash(pendingTarget),
                    pendingTarget.length === backupTarget.length && hash(pendingTarget) === hash(backupTarget)
                ].join(" / "),
                "Original checkpoint order count / duplicates / fingerprint: " + [cpOrder.length,dup(cpOrder),hash(cpOrder)].join(" / "),
                "Current UID positions in checkpoint order / checkpoint target / pending / backup: " + [
                    pos(cpOrder,uid),pos(cpTarget,uid),pos(pendingTarget,uid),pos(backupTarget,uid)
                ].join(" / ")
            ];
            lines.push.apply(lines, summary("V116 ORIGINAL CHECKPOINT RECORD",cp,true));
            lines.push.apply(lines, summary("CURRENT PENDING TARGET RECORD",pt,false));
            lines.push.apply(lines, summary("PRE-V136 PREVIOUS-TARGET BACKUP RECORD",bk,false));
            lines.push("", "Fingerprints are compact comparison checks, not cryptographic signatures.",
                "No queue or storage records were modified.");
            window.prompt("DBN V145 COMPACT READ-ONLY METADATA — press Ctrl+A, then Ctrl+C:",lines.join("\n"));
        } catch (e) {
            window.prompt("DBN V145 METADATA DIAGNOSTIC ERROR",
                "DBN V145 METADATA DIAGNOSTIC ERROR\nChannel: " + channelName() +
                "\nReason: " + String(e && e.message || e) +
                "\nRead-only: true; moveMedia requests sent: 0\nNo queue or saved recovery records were modified.");
        } finally {
            diagnosticRunning = false;
            updateUndoButton();
        }
    }

    function runStorageKeyScanV150() {
        if (diagnosticRunning || applying) { alert("A shuffle operation is active. No scan was run."); return; }
        diagnosticRunning = true;
        try {
            var prefix = "dbnBroadcastShuffleUndoV1:";
            var matches = [];
            for (var i = 0; i < localStorage.length; i++) {
                var key = localStorage.key(i);
                if (!key || key.indexOf(prefix) !== 0) continue;
                if (key.toLowerCase().indexOf("classic-tv") === -1) continue;
                var raw = localStorage.getItem(key), parsed = null, parseError = "";
                try { parsed = JSON.parse(raw); } catch (e) { parseError = String(e && e.message || e); }
                var arr = parsed && Array.isArray(parsed.order) ? parsed.order :
                    (parsed && Array.isArray(parsed.targetOrder) ? parsed.targetOrder : null);
                matches.push({
                    key: key,
                    characters: raw ? raw.length : 0,
                    parse: parsed === null ? (parseError ? "ERROR: " + parseError : "null") : "valid JSON",
                    purpose: parsed && parsed.purpose ? String(parsed.purpose) : "not recorded",
                    completed: parsed && parsed.completed === true ? "true" : (parsed && parsed.completed === false ? "false" : "not recorded"),
                    entries: arr ? arr.length : 0,
                    first: arr ? arr.slice(0, 8).join(",") : "",
                    last: arr ? arr.slice(-8).join(",") : ""
                });
            }
            matches.sort(function(a,b){return a.key.localeCompare(b.key);});
            var lines = [
                "DBN V150 READ-ONLY CASE-INSENSITIVE STORAGE-KEY SCAN",
                "Current CHANNEL.name: " + channelName(),
                "Storage prefix scanned: " + prefix,
                "Matching Classic-TV-related keys: " + matches.length,
                "No values were written, changed, or removed; no playlist requests or moves were sent."
            ];
            matches.forEach(function(x,n){
                lines.push("");
                lines.push("RECORD " + (n+1));
                lines.push("Exact key: " + x.key);
                lines.push("Characters: " + x.characters);
                lines.push("JSON: " + x.parse);
                lines.push("Purpose / completed: " + x.purpose + " / " + x.completed);
                lines.push("Order entries: " + x.entries);
                lines.push("First 8 / last 8 UIDs: " + x.first + " / " + x.last);
            });
            window.prompt("DBN V150 STORAGE-KEY SCAN — press Ctrl+A, then Ctrl+C:", lines.join("\n"));
        } catch(e) {
            window.prompt("DBN V150 STORAGE SCAN ERROR", "Reason: " + String(e && e.message || e) +
                "\nRead-only: true; no moves or storage changes.");
        } finally { diagnosticRunning = false; updateUndoButton(); }
    }

    function runCompactPendingTargetAuditV152() {
        if (diagnosticRunning || applying) { alert("A shuffle operation is active. No audit was run."); return; }
        diagnosticRunning = true;
        try {
            // Use the exact key discovered by V150. Do not derive it from CHANNEL.name,
            // which CyTube currently exposes as lowercase "classic-tv".
            var exactChannel = "Classic-TV";
            var key = C.undoPrefix + exactChannel + ":v116-pending-target";
            var raw = getStore(key), pending = null;
            try { pending = JSON.parse(raw || "null"); } catch(e) {}
            if (!pending || !Array.isArray(pending.targetOrder))
                throw new Error("The exact saved target key was not readable: " + key);
            var items = queueEntries();
            if (!items.length) throw new Error("Browser queue could not be read.");
            var byUid = Object.create(null);
            items.forEach(function(item) { byUid[String(item.uid)] = item; });
            var overrideKey = C.overridePrefix + exactChannel;
            var overrideRaw = getStore(overrideKey);
            if (overrideRaw === null) {
                var lowerOverrideKey = C.overridePrefix + String(channelName()).toLowerCase();
                overrideRaw = getStore(lowerOverrideKey);
                if (overrideRaw !== null) overrideKey = lowerOverrideKey;
            }
            var saved = {};
            try { saved = JSON.parse(overrideRaw || "{}") || {}; } catch(e) { saved = {}; }
            var order = pending.targetOrder.map(String);
            var protectedUid = pending.currentUid == null ? null : String(pending.currentUid);
            var seen = Object.create(null), duplicates = 0, missing = 0, classified = [];
            order.forEach(function(uid) {
                if (seen[uid]) duplicates++;
                seen[uid] = true;
                if (protectedUid !== null && uid === protectedUid) return;
                var item = byUid[uid];
                if (!item) { missing++; return; }
                classified.push({kind: classification(item, saved)});
            });
            var programs = classified.filter(function(x) { return x.kind === "program"; }).length;
            var commercials = classified.length - programs;
            var gaps = new Array(Math.max(0, programs - 1)).fill(0);
            var pc = 0, adjacent = 0, leading = 0, trailing = 0;
            classified.forEach(function(x, i) {
                if (x.kind === "program") pc++;
                else {
                    if (i > 0 && classified[i - 1].kind === "commercial") adjacent++;
                    if (pc === 0) leading++;
                    else if (pc >= programs) trailing++;
                    else gaps[pc - 1]++;
                }
            });
            var min = gaps.length ? Math.min.apply(null, gaps) : 0;
            var max = gaps.length ? Math.max.apply(null, gaps) : 0;
            var occupied = gaps.filter(function(n) { return n > 0; }).length, hist = {};
            gaps.forEach(function(n) { hist[n] = (hist[n] || 0) + 1; });
            var histText = Object.keys(hist).sort(function(a,b) { return Number(a)-Number(b); })
                .map(function(n) { return n + " commercials: " + hist[n] + " gaps"; }).join("; ");
            var report = [
                "DBN V152 READ-ONLY SAVED TARGET SEQUENCE AUDIT",
                "CyTube CHANNEL.name: " + channelName(),
                "Exact saved target key: " + key,
                "Saved target JSON characters: " + raw.length,
                "Override key used: " + overrideKey,
                "Target entries / classified / excluded saved protected UID: " + order.length + " / " + classified.length + " / " + (protectedUid === null ? 0 : 1),
                "Missing UIDs / duplicate UIDs: " + missing + " / " + duplicates,
                "Programs / commercials: " + programs + " / " + commercials,
                "Adjacent commercial pairs: " + adjacent,
                "Commercials before first / after last program: " + leading + " / " + trailing,
                "Available gaps / occupied gaps: " + gaps.length + " / " + occupied,
                "Commercials per gap min / max: " + min + " / " + max,
                "Gap distribution: " + (histText || "not applicable"),
                "Commercials can fit without adjacency (simple gap count): " + String(commercials <= gaps.length),
                "Target first 12 UIDs: " + order.slice(0,12).join(", "),
                "Target last 12 UIDs: " + order.slice(-12).join(", "),
                "Read-only: true; moveMedia requests: 0; storage writes/removals: 0; queue changes: 0."
            ].join("\n");
            window.prompt("DBN V152 SAVED TARGET AUDIT — press Ctrl+A, then Ctrl+C:", report);
        } catch(e) {
            window.prompt("DBN V152 SAVED TARGET AUDIT ERROR",
                "Reason: " + String(e && e.message || e) + "\nRead-only: true; no moves or storage changes.");
        } finally { diagnosticRunning = false; updateUndoButton(); }
    }

    function runProgramCommercialSequenceAuditV139() {
        if (diagnosticRunning || applying) {
            alert("A shuffle operation is active. No sequence audit was run.");
            return;
        }
        diagnosticRunning = true;
        try {
            var name = channelName();
            var pendingKey = C.undoPrefix + canonicalStorageChannelName() + ":v116-pending-target";
            var pending = null, parseError = "";
            try { pending = JSON.parse(getStore(pendingKey) || "null"); }
            catch (e) { parseError = String(e && e.message || e); }

            var liveItems = queueEntries();
            if (!liveItems.length) throw new Error("The browser queue could not be read. No data was changed.");
            var liveOrder = liveItems.map(function (item) { return String(item.uid); });
            var itemByUid = Object.create(null);
            liveItems.forEach(function (item) { itemByUid[String(item.uid)] = item; });
            var savedOverrides = overrides();

            var protectedUid = pending && pending.currentUid != null ? String(pending.currentUid) : null;
            function analyzeOrder(label, order) {
                var missing = [], duplicateCount = order.length - new Set(order).size;
                var excludedProtected = 0, items = [];
                order.forEach(function (uid) {
                    if (protectedUid !== null && String(uid) === protectedUid) { excludedProtected++; return; }
                    var item = itemByUid[String(uid)];
                    if (!item) { missing.push(String(uid)); return; }
                    items.push({ uid:String(uid), title:item.title, duration:item.duration,
                        kind:classification(item, savedOverrides) });
                });
                var programs = items.filter(function (x) { return x.kind === "program"; }).length;
                var commercials = items.length - programs;
                var adjacent = 0, leading = 0, trailing = 0, programCount = 0;
                var gapBuckets = [];
                for (var g = 0; g < Math.max(0, programs - 1); g++) gapBuckets.push(0);
                items.forEach(function (item, index) {
                    if (item.kind === "program") {
                        programCount++;
                    } else {
                        if (index > 0 && items[index - 1].kind === "commercial") adjacent++;
                        if (programCount === 0) leading++;
                        else if (programCount >= programs) trailing++;
                        else gapBuckets[programCount - 1]++;
                    }
                });
                var nonempty = gapBuckets.filter(function (n) { return n > 0; });
                var minGap = gapBuckets.length ? Math.min.apply(null, gapBuckets) : 0;
                var maxGap = gapBuckets.length ? Math.max.apply(null, gapBuckets) : 0;
                var balanced = gapBuckets.length === 0 ? commercials === 0 || programs <= 1
                    : maxGap - minGap <= 1;
                var adPositions = [];
                items.forEach(function (item, index) { if (item.kind === "commercial") adPositions.push(index); });
                var programRunsBetweenAds = [];
                for (var a = 1; a < adPositions.length; a++) {
                    var between = 0;
                    for (var k = adPositions[a - 1] + 1; k < adPositions[a]; k++)
                        if (items[k].kind === "program") between++;
                    programRunsBetweenAds.push(between);
                }
                var maxProgramsBetweenAds = programRunsBetweenAds.length
                    ? Math.max.apply(null, programRunsBetweenAds) : 0;
                var minProgramsBetweenAds = programRunsBetweenAds.length
                    ? Math.min.apply(null, programRunsBetweenAds) : 0;
                var enoughGaps = commercials <= Math.max(0, programs - 1);
                return {
                    label:label, entries:order.length, classified:items.length, excludedProtected:excludedProtected, missing:missing,
                    duplicates:duplicateCount, programs:programs, commercials:commercials,
                    adjacent:adjacent, leading:leading, trailing:trailing,
                    gaps:gapBuckets.length, occupiedGaps:nonempty.length,
                    minPerGap:minGap, maxPerGap:maxGap, balanced:balanced,
                    noAdjacentWhenEnoughGaps:!enoughGaps || adjacent === 0,
                    maxProgramsBetweenAds:maxProgramsBetweenAds,
                    minProgramsBetweenAds:minProgramsBetweenAds,
                    gapBuckets:gapBuckets
                };
            }
            function addReport(lines, result) {
                lines.push("", result.label,
                    "Entries in order: " + result.entries,
                    "Entries classified: " + result.classified,
                    "Original protected video excluded from shuffle metrics: " + result.excludedProtected,
                    "UIDs missing from current browser queue: " + result.missing.length,
                    "Duplicate UIDs in order: " + result.duplicates,
                    "Programs: " + result.programs,
                    "Commercials: " + result.commercials,
                    "Adjacent commercial pairs: " + result.adjacent,
                    "Commercials before first program / after last program: " + result.leading + " / " + result.trailing,
                    "Available gaps between programs: " + result.gaps,
                    "Gaps containing commercials: " + result.occupiedGaps,
                    "Commercials per program gap (min / max): " + result.minPerGap + " / " + result.maxPerGap,
                    "Commercial counts evenly balanced across gaps: " + result.balanced,
                    "No adjacent commercials when enough gaps exist: " + result.noAdjacentWhenEnoughGaps,
                    "Programs between consecutive commercials (min / max): " + result.minProgramsBetweenAds + " / " + result.maxProgramsBetweenAds,
                    "Commercials per gap, in order: " + (result.gapBuckets.length ? result.gapBuckets.join(", ") : "not applicable"));
            }

            var live = analyzeOrder("LIVE BROWSER QUEUE SEQUENCE", liveOrder);
            var targetOrder = pending && Array.isArray(pending.targetOrder)
                ? pending.targetOrder.filter(function (x) { return x !== null && x !== undefined; }).map(String)
                : [];
            var target = targetOrder.length ? analyzeOrder("SAVED SHUFFLE TARGET SEQUENCE", targetOrder) : null;
            var diff = -1, diffCount = 0;
            if (target) {
                var n = Math.min(targetOrder.length, liveOrder.length);
                for (var i = 0; i < n; i++) if (targetOrder[i] !== liveOrder[i]) {
                    if (diff < 0) diff = i;
                    diffCount++;
                }
                diffCount += Math.abs(targetOrder.length - liveOrder.length);
                if (targetOrder.length !== liveOrder.length && diff < 0) diff = n;
            }
            var out = [
                "DBN V139 READ-ONLY PROGRAM / COMMERCIAL SEQUENCE AUDIT",
                "Channel: " + name,
                "Classification rule: saved manual override; otherwise title explicitly contains commercial/commerical/comercial; otherwise duration under 5:00 is commercial; all other/unknown durations are programs.",
                "Saved pending target exists: " + !!pending,
                "Saved pending target parse error: " + (parseError || "none"),
                "Current browser queue entries: " + liveOrder.length,
                "Current playing UID: " + String(currentUid()),
                "Original protected UID from completed shuffle: " + String(protectedUid),
                "Pending target entries: " + targetOrder.length,
                "Pending target vs live browser positional differences: " + (target ? diffCount : "not available"),
                "First target/live mismatch index (zero-based): " + (target ? diff : "not available"),
                "Audit is read-only: true",
                "moveMedia requests sent: 0",
                "Checkpoint and pending-target records changed: false",
                "Live queue changed: false"
            ];
            addReport(out, live);
            if (target) addReport(out, target);
            else out.push("", "SAVED SHUFFLE TARGET SEQUENCE", "Unavailable: pending target is missing or unreadable.");
            out.push("", "NOTE: This audit uses the existing browser queue and saved target. It does not request the server playlist.");
            window.prompt("DBN V139 READ-ONLY SEQUENCE AUDIT — press Ctrl+A, then Ctrl+C to copy:", out.join("\n"));
        } catch (e) {
            window.prompt("DBN V139 SEQUENCE AUDIT ERROR", "Reason: " + String(e && e.message || e) +
                "\nRead-only: true; moveMedia requests sent: 0\nNo queue, checkpoint, or pending-target changes were made.");
        } finally {
            diagnosticRunning = false;
            updateUndoButton();
        }
    }

    function runResumePreflightDiagnosticV134() {
        if (diagnosticRunning || applying) { alert("A shuffle operation is already active. No diagnostic was run."); return; }
        if (!allowed()) { alert("Administrator playlist-move permission is required. No diagnostic was run."); return; }
        diagnosticRunning = true;
        try {
            var name = channelName();
            var snapshotKey = C.undoPrefix + canonicalStorageChannelName() + ":v116-first-batch-checkpoint";
            var pendingKey = C.undoPrefix + canonicalStorageChannelName() + ":v116-pending-target";
            var checkpoint = null, pending = null, parseError = "";
            try {
                checkpoint = JSON.parse(getStore(snapshotKey) || "null");
                pending = JSON.parse(getStore(pendingKey) || "null");
            } catch (e) { parseError = String(e && e.message || e); }
            function arr(v) { return Array.isArray(v) ? v.map(String) : []; }
            function dup(a) { return a.length - new Set(a).size; }
            function diff(a,b) {
                var n=Math.min(a.length,b.length),c=0,first=-1;
                for(var i=0;i<n;i++) if(a[i]!==b[i]) { if(first<0)first=i; c++; }
                if(a.length!==b.length) { if(first<0)first=n; c+=Math.abs(a.length-b.length); }
                return {first:first,count:c};
            }
            var cp=arr(checkpoint&&checkpoint.order), targetSaved=arr(pending&&pending.targetOrder);
            var live=fullQueueOrder().map(String), current=currentUid(), currentText=String(current);
            var currentIndex=live.indexOf(currentText), q=window.PL_ACTION_QUEUE||null;
            var idle=!q||(!q._lock&&(!q._q||q._q.length===0));
            var cache=window.__DBN_V123_AUTHORITATIVE_PLAYLIST_CACHE__;
            var cacheAge=cache?Date.now()-cache.at:Infinity;
            var cacheUsable=!!cache&&cacheAge>=0&&cacheAge<60000&&cache.channel===name&&
                Array.isArray(cache.order)&&exactOrderMatches(cache.order,live);
            var checks=[];
            checks.push(["Checkpoint present and readable",!!checkpoint&&Array.isArray(checkpoint.order)&&!parseError]);
            checks.push(["Pending target present and readable",!!pending&&Array.isArray(pending.targetOrder)]);
            checks.push(["Checkpoint length equals live queue",cp.length===live.length]);
            checks.push(["Pending target length equals live queue",targetSaved.length===live.length]);
            checks.push(["Live queue has no duplicate UIDs",dup(live)===0]);
            checks.push(["Checkpoint has no duplicate UIDs",dup(cp)===0]);
            checks.push(["Pending target has no duplicate UIDs",dup(targetSaved)===0]);
            var liveSet=new Set(live);
            checks.push(["Checkpoint UID set equals live UID set",cp.length===live.length&&cp.every(function(x){return liveSet.has(x);})&&new Set(cp).size===liveSet.size]);
            checks.push(["Pending target UID set equals live UID set",targetSaved.length===live.length&&targetSaved.every(function(x){return liveSet.has(x);})&&new Set(targetSaved).size===liveSet.size]);
            checks.push(["Current UID exists exactly once in live queue",current!==null&&live.filter(function(x){return x===currentText;}).length===1]);
            checks.push(["Current UID exists exactly once in pending target",targetSaved.filter(function(x){return x===currentText;}).length===1]);
            checks.push(["Pending target references correct checkpoint",!!pending&&pending.checkpointKey===snapshotKey]);
            checks.push(["Browser playlist action queue is idle",idle]);
            var rebased=[],rebaseError="",moves=[],planError="";
            if(currentIndex>=0&&targetSaved.length===live.length) {
                rebased=targetSaved.filter(function(uid){return uid!==currentText;});
                rebased.splice(currentIndex,0,currentText);
                checks.push(["Rebased target has correct length and unique UIDs",rebased.length===live.length&&dup(rebased)===0]);
                checks.push(["Rebased target pins current UID at live index",rebased[currentIndex]===currentText&&rebased.filter(function(x){return x===currentText;}).length===1]);
                if(rebased.length===live.length&&dup(rebased)===0&&rebased[currentIndex]===currentText) {
                    try { moves=buildMovePlanProtectingCurrent(live,rebased,currentText); }
                    catch(e) { planError=String(e&&e.message||e); }
                } else rebaseError="Rebased target failed length/uniqueness/current-index validation.";
            } else rebaseError="Cannot rebase: current UID is missing or pending target length differs from live queue.";
            checks.push(["Protected-current move plan builds successfully",!planError&&!rebaseError&&rebased.length===live.length]);
            var livePending=diff(live,targetSaved),liveCheckpoint=diff(live,cp);
            var out=[
                "DBN V134 READ-ONLY RESUME PREFLIGHT DIAGNOSTIC",
                "Channel: "+name,
                "No moveMedia requests sent; no playlist changes made.",
                "Checkpoint parse error: "+(parseError||"none"),
                "Checkpoint exists / entries: "+!!checkpoint+" / "+cp.length,
                "Pending target exists / entries: "+!!pending+" / "+targetSaved.length,
                "Pending checkpoint key matches: "+String(!!pending&&pending.checkpointKey===snapshotKey),
                "Live queue entries: "+live.length,
                "Current playing UID / live index: "+currentText+" / "+currentIndex,
                "Pending target vs live positional differences: "+livePending.count,
                "Checkpoint vs live positional differences: "+liveCheckpoint.count,
                "Current UID index in pending target: "+targetSaved.indexOf(currentText),
                "Browser action queue idle: "+idle,
                "Authoritative playlist cache usable: "+cacheUsable,
                "Authoritative cache age ms: "+(cache?cacheAge:"not present"),
                "Authoritative cache order matches live: "+(cache&&Array.isArray(cache.order)?exactOrderMatches(cache.order,live):"not available"),
                "Preflight checks passed: "+checks.filter(function(x){return x[1];}).length+" / "+checks.length
            ];
            checks.forEach(function(x,i){out.push((i+1)+". "+(x[1]?"PASS":"FAIL")+" — "+x[0]);});
            out.push("Rebase error: "+(rebaseError||"none"));
            out.push("Move-plan error: "+(planError||"none"));
            out.push("Planned move requests after protecting current video: "+moves.length);
            if(moves.length) out.push("First planned move (not sent): from UID "+moves[0].from+" after "+moves[0].after);
            out.push("Live first 12 UIDs: "+live.slice(0,12).join(", "));
            out.push("Pending first 12 UIDs: "+targetSaved.slice(0,12).join(", "));
            out.push("Rebased target first 12 UIDs: "+rebased.slice(0,12).join(", "));
            window.prompt("DBN V134 READ-ONLY RESUME PREFLIGHT DIAGNOSTIC — press Ctrl+A, then Ctrl+C:",out.join("\n"));
        } catch(e) {
            window.prompt("DBN V134 READ-ONLY DIAGNOSTIC ERROR — press Ctrl+A, then Ctrl+C:",
                "DBN V134 DIAGNOSTIC ERROR\nReason: "+String(e&&e.message||e)+"\nNo moveMedia requests sent; no playlist or recovery data changed.");
        } finally { diagnosticRunning=false; updateUndoButton(); }
    }

    async function runV134AuthoritativePlaylistDiagnostic() {
        if (window.__DBN_V134_PLAYLIST_DIAG_RUNNING__) return;
        window.__DBN_V134_PLAYLIST_DIAG_RUNNING__ = true;
        var sock = window.socket;
        var channel = channelName();
        var live = fullQueueOrder().map(String);
        var started = Date.now();
        var done = false, timer = null;
        var onPlaylist = function(payload) {
            if (done) return;
            done = true;
            if (timer) window.clearTimeout(timer);
            if (typeof sock.off === "function") sock.off("playlist", onPlaylist);
            else if (typeof sock.removeListener === "function") sock.removeListener("playlist", onPlaylist);
            var entries = Array.isArray(payload) ? payload :
                (payload && Array.isArray(payload.playlist) ? payload.playlist :
                (payload && Array.isArray(payload.queue) ? payload.queue :
                (payload && Array.isArray(payload.items) ? payload.items : null)));
            var server = entries ? entries.map(function(e){return e && e.uid != null ? String(e.uid) : null;}).filter(function(x){return x !== null;}) : [];
            var dup = server.length - new Set(server).size;
            var first = -1, differing = 0;
            for (var i=0;i<Math.max(server.length,live.length);i++) {
                if (server[i] !== live[i]) { if(first<0) first=i; differing++; }
            }
            if (entries && server.length === live.length && differing === 0) {
                window.__DBN_V123_AUTHORITATIVE_PLAYLIST_CACHE__ = {
                    channel: channel,
                    at: Date.now(),
                    order: server.slice()
                };
            }
            var report = [
                "DBN V134 READ-ONLY AUTHORITATIVE PLAYLIST REQUEST TEST",
                "Channel: "+channel,
                "Request sent: requestPlaylist only",
                "moveMedia requests sent: 0",
                "Playlist changes requested: none",
                "Response received: yes",
                "Response time ms: "+(Date.now()-started),
                "Socket remained current/connected: "+String(window.socket===sock && !!sock.connected),
                "Payload type: "+(Array.isArray(payload)?"array":typeof payload),
                "Payload keys: "+(payload&&typeof payload==="object"?Object.keys(payload).join(", "):"none"),
                "Recognized playlist array: "+String(!!entries),
                "Server entries / readable UIDs: "+(entries?entries.length:0)+" / "+server.length,
                "Browser entries: "+live.length,
                "Server duplicate UIDs: "+dup,
                "Server order exactly matches browser: "+String(!!entries && server.length===live.length && differing===0),
                "First differing index: "+first,
                "Total differing positions: "+differing,
                "Server first 12 UIDs: "+server.slice(0,12).join(", "),
                "Browser first 12 UIDs: "+live.slice(0,12).join(", "),
                "No moveMedia requests sent; no checkpoint or pending-target data changed."
            ].join("\n");
            window.prompt("DBN V134 AUTHORITATIVE PLAYLIST TEST COMPLETE — press Ctrl+A, then Ctrl+C:",report);
            window.__DBN_V134_PLAYLIST_DIAG_RUNNING__ = false;
        };
        if (!sock || !sock.connected || typeof sock.emit !== "function" || typeof sock.on !== "function") {
            window.__DBN_V134_PLAYLIST_DIAG_RUNNING__ = false;
            window.alert("V134 test blocked: CyTube socket is not connected or does not support playlist events. No requests sent.");
            return;
        }
        await waitForDbnPlaylistRequestCooldown();
        if (window.socket !== sock || !sock.connected) {
            window.__DBN_V134_PLAYLIST_DIAG_RUNNING__ = false;
            window.alert("V134 test stopped: the CyTube socket changed while waiting for the playlist-request cooldown. No request was sent.");
            return;
        }
        sock.on("playlist", onPlaylist);
        timer = window.setTimeout(function(){
            if(done) return;
            done=true;
            if(typeof sock.off==="function")sock.off("playlist",onPlaylist);
            else if(typeof sock.removeListener==="function")sock.removeListener("playlist",onPlaylist);
            window.__DBN_V134_PLAYLIST_DIAG_RUNNING__ = false;
            window.prompt("DBN V134 AUTHORITATIVE PLAYLIST TEST TIMED OUT — press Ctrl+A, then Ctrl+C:",
                "DBN V134 READ-ONLY AUTHORITATIVE PLAYLIST REQUEST TEST\nChannel: "+channel+
                "\nrequestPlaylist emitted: yes\nResponse received within 15 seconds: no"+
                "\nSocket still current/connected: "+String(window.socket===sock && !!sock.connected)+
                "\nmoveMedia requests sent: 0\nNo playlist changes or recovery-data changes made.");
        },15000);
        try { markDbnPlaylistRequest(); sock.emit("requestPlaylist"); }
        catch(e) {
            if(timer)window.clearTimeout(timer);
            if(typeof sock.off==="function")sock.off("playlist",onPlaylist);
            else if(typeof sock.removeListener==="function")sock.removeListener("playlist",onPlaylist);
            done=true;
            window.__DBN_V134_PLAYLIST_DIAG_RUNNING__ = false;
            window.prompt("DBN V134 AUTHORITATIVE PLAYLIST REQUEST ERROR",
                "requestPlaylist emit error: "+String(e&&e.message||e)+"\nmoveMedia requests sent: 0\nNo queue or recovery-data changes made.");
        }
    }

    // V201: standalone diagnostics are available only inside the private admin panel.
    function dbn200AddPrivateDiagnostics(modal) {
        var section=document.createElement("details");
        section.style.cssText="margin:12px 14px;padding:10px;border:1px solid #713030;border-radius:5px;background:#190707;color:#fff";
        var summary=document.createElement("summary");
        summary.textContent="LEGACY DIAGNOSTICS / RECOVERY TOOLS";
        summary.style.cssText="cursor:pointer;font-weight:900;color:#fff";
        section.appendChild(summary);
        var entries=[
            ["DBN V134 READ-ONLY SERVER PLAYLIST TEST","Requests the authoritative playlist from CyTube and compares it; sends no video moves",runV134AuthoritativePlaylistDiagnostic],
            ["DBN V134 READ-ONLY RESUME PREFLIGHT DIAGNOSTIC","Read-only diagnosis and protected move-plan calculation; sends no moves",runResumePreflightDiagnosticV134],
            ["DBN V150 READ-ONLY STORAGE-KEY SCAN","Find existing Classic-TV shuffle records regardless of channel-name capitalization",runStorageKeyScanV150],
            ["DBN V152 READ-ONLY SAVED TARGET AUDIT","Read-only analysis of the exact Classic-TV saved pending target key",runCompactPendingTargetAuditV152],
            ["DBN V139 READ-ONLY PROGRAM / COMMERCIAL SEQUENCE AUDIT","Audits the live queue and saved shuffle target without moving videos or changing saved data",runProgramCommercialSequenceAuditV139],
            ["DBN V146 COMPACT READ-ONLY METADATA","Compact read-only report of checkpoint, pending target, backup, counts, fingerprints and current UID positions; changes nothing",runSavedShuffleMetadataDiagnosticV145],
            ["DBN V145 READ-ONLY SERVER / SEQUENCE DIAGNOSTIC","Compares server, browser, saved target and current playback position; sends no video moves",runReadOnlyServerSequenceDiagnosticV145],
            ["DBN V147 READ-ONLY EXECUTION HISTORY DIAGNOSTIC","Compares current server order with saved checkpoint, pending target and backup metadata; no moves or storage changes",runExecutionHistoryDiagnosticV147],
            ["DBN V157 READ-ONLY EXECUTION JOURNAL","Displays the saved per-move request, server-event, and browser-queue trace; sends no playlist requests",runExecutionJournalDiagnosticV157],
            ["DBN PROTECTED RECOVERY PREVIEW V104","Read-only recovery calculation; current video is protected",runProtectedRecoveryPreviewV104],
            ["DBN RECOVERY STATE DIAGNOSTIC V104","Read-only inspection of the live queue and saved recovery snapshots",runRecoveryStateDiagnosticV104],
            ["DBN V118 READ-ONLY V116 CHECKPOINT DIAGNOSTIC","Inspect V116 checkpoint and pending target without changing either or moving videos",runV116CheckpointDiagnosticV119]
        ];
        entries.forEach(function(entry){
            var btn=document.createElement("button");btn.type="button";
            btn.className="dbn-bs-action";btn.textContent=entry[0];btn.title=entry[1];
            btn.style.cssText="display:block;margin:6px 0;border:1px solid #ff3838;color:#fff;background:#190707;font-weight:900";
            btn.addEventListener("click",function(){if(!allowed()){alert("Administrator playlist-move permission is required.");return;}entry[2]();});
            section.appendChild(btn);
        });
        var foot=modal.querySelector(".dbn-bs-foot");foot.appendChild(section);
    }
    function addButton() {
        var motd = document.getElementById("motd");
        if (!motd) return false;
        addStyles();
        if (!allowed()) {
            [C.button, "dbn-one-click-shuffle-v198"].forEach(function(id) {
                var el = document.getElementById(id);
                if (el) el.remove();
            });
            return false;
        }
        var button = document.getElementById(C.button);
        if (!button) {
            button = document.createElement("button");
            button.type = "button"; button.id = C.button;
            button.textContent = "DBN TV SHUFFLE";
            button.title = "Open the private DBN Intelligent Broadcast Shuffle";
            button.style.display = "block";
            button.style.margin = "14px auto 28px";
            button.addEventListener("click", openPreview);
            motd.appendChild(button);
        }
        button.style.setProperty("margin-bottom", "28px", "important");
        if (button.textContent !== "DBN TV SHUFFLE — ADVANCED SETTINGS") button.textContent = "DBN TV SHUFFLE — ADVANCED SETTINGS";
        button.title = "Open advanced settings, recovery and diagnostics without starting a shuffle";
        var quick = document.getElementById("dbn-one-click-shuffle-v198");
        if (!quick) {
            quick=document.createElement("button");quick.type="button";quick.id="dbn-one-click-shuffle-v198";
            quick.textContent="SHUFFLE PLAYLIST NOW";
            quick.title="Immediately generate, save and run a fresh verified broadcast shuffle using the selected speed. Keep this tab open; do not manually edit the queue.";
            quick.style.cssText="display:block;margin:14px auto 4px;padding:14px 24px;background:#a81717;color:#fff;border:2px solid #ff4545;border-radius:7px;font-size:18px;font-weight:900;box-shadow:0 0 14px #a81717;cursor:pointer";
            quick.addEventListener("click",dbn198OneClick);
            motd.insertBefore(quick,button);
        }
        return true;
    }
    function initialize() {
        // Keep visibility synchronized with login, logout and rank changes.
        setInterval(addButton, 500);
        addButton();
        if (window.MutationObserver && document.body) {
            var observer = new MutationObserver(function () {
                if (!allowed() || !document.getElementById(C.button) || !document.getElementById("dbn-one-click-shuffle-v198")) addButton();
            });
            observer.observe(document.body, { childList: true, subtree: true });
        }
        readUndo();
        console.log("[DBN Advanced Broadcast Shuffle V176] Reviewed alternating program/commercial target is applied; current video protected.");
    }
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", initialize, { once: true });
    } else {
        initialize();
    }
})();
} catch (error) { console.error("[DBN V201] advanced shuffle startup failed:", error); }
console.info("[DBN V201] Full shared script reached end.");

console.info("[DBN V201] Adaptive shuffle pacing: 150–2000 ms; reconnection window: 90000 ms.");


/* V203: independent banner size failsafe. V201 modules untouched. */
(function () {
    'use strict';
    if (window.__DBNV203BannerGuard) return;
    window.__DBNV203BannerGuard = true;
    var id = 'dbn-v203-banner-size-failsafe';
    var originalId = 'dbn-infinite-carousel-styles-v1';
    var savedCarouselStyle = null;
    var css = `
#motd .motd-banners > .column {
    max-width: clamp(150px,18vw,230px) !important;
    min-width: 0 !important;
}
#motd .motd-banners > .column > a[href],
#motd .motd-banners > .column > a[href] img {
    max-width: 100% !important;
    min-width: 0 !important;
}
#motd .motd-banners > .column > a[href] img {
    height: auto !important;
}
@media(max-width:600px) {
    #motd .motd-banners > .column { max-width:72vw !important; }
}
`;
    function ensure() {
        if (!document.head) return;
        var original = document.getElementById(originalId);
        if (original && original.tagName === 'STYLE' && original.textContent) {
            if (!savedCarouselStyle) savedCarouselStyle = original.cloneNode(true);
            if (original.disabled) original.disabled = false;
        } else if (!original && savedCarouselStyle) {
            document.head.appendChild(savedCarouselStyle.cloneNode(true));
        }
        var guard = document.getElementById(id);
        if (!guard) {
            guard = document.createElement('style');
            guard.id = id;
            guard.textContent = css;
            document.head.appendChild(guard);
        }
        if (guard.disabled) guard.disabled = false;
    }
    function start() {
        ensure();
        // Watch only stylesheet insertions/removals, never the moving track.
        if (window.MutationObserver && document.head) {
            new MutationObserver(ensure).observe(document.head, {childList:true});
        }
        window.setInterval(function () { if (!document.hidden) ensure(); }, 2000);
        document.addEventListener('visibilitychange', function () {
            if (!document.hidden) ensure();
        });
        console.info('[DBN V203] Independent banner size failsafe active.');
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, {once:true});
    else start();
})();

/* DBN V245 — Daily featured channel, with all V244 dashboard features retained. */
;try {
(function DBNBroadcastDashboardV227() {
    'use strict';
    if (window.__DBNV227BroadcastDashboard) return;
    window.__DBNV227BroadcastDashboard = true;
    var ID = 'dbn-network-dashboard-v227', STYLE = ID + '-css', INSET = ID + '-inset';
    var bar, inset, fields, sock, anchor, pending, lastUid, activeSince = 0, lastState = {}, handlers = {};
    // V264: small, same-origin preferences. Only booleans are stored; there
    // are no account identifiers, remote writes, or requests for customization.
    var DASH_PREF_KEY='dbnPublicNetworkDirectoryDashboardPreferencesV1';
    var DASH_SECTIONS=[
        ['rank','Current channel ranking'],['channelHistory','Channel history · audience & programs'],
        ['networkHistory','Network audience history'],['yesterday','Same-time-yesterday audience'],
        ['activity','Channel activity meter'],['rising','Fastest rising channel'],['dailyPeak','24-hour audience peak'],
        ['featured','Channel of the Day'],['topChannels','Top 10 DBN channels'],['spotlight','Inactive channel spotlight'],
        ['programBoard','Top 10 DBN programs'],['gems','Hidden Gems'],['recordBook','DBN Network Record Book'],['heatmap','Network audience heatmap']
    ];
    var DASH_EXPAND=['channelHistory','programBoard','recordBook','heatmap'];
    var DASH_COMPACT=['rank','channelHistory','activity','topChannels','spotlight'];
    function dashboardPreset(mode){
        var visible={},expanded={};
        DASH_SECTIONS.forEach(function(def){visible[def[0]]=mode==='compact'?DASH_COMPACT.indexOf(def[0])!==-1:true;});
        DASH_EXPAND.forEach(function(id){expanded[id]=mode==='full';});
        return {version:1,visible:visible,expanded:expanded};
    }
    function decodeDashboardPrefs(raw){
        var clean=dashboardPreset('default'),p;
        if(typeof raw!=='string'||raw.length>4096)return clean;
        try{p=JSON.parse(raw);}catch(_){return clean;}
        if(!p||p.version!==1||!p.visible||!p.expanded||
           typeof p.visible!=='object'||typeof p.expanded!=='object'||Array.isArray(p.visible)||Array.isArray(p.expanded))return clean;
        DASH_SECTIONS.forEach(function(def){var id=def[0];if(typeof p.visible[id]==='boolean')clean.visible[id]=p.visible[id];});
        DASH_EXPAND.forEach(function(id){if(typeof p.expanded[id]==='boolean')clean.expanded[id]=p.expanded[id];});
        return clean;
    }
    var dashboardPrefs=dashboardPreset('default'),dashboardPrefsRaw=null,dashboardPrefsLoaded=false,
        dashboardPrefsSaved=true,dashboardCustomizeOpen=false,dashboardLayoutDirty=true,dashboardMenuDirty=true;
    function dashboardVisible(id){return dashboardPrefs.visible[id]!==false;}
    function dashboardExpanded(id){return dashboardVisible(id)&&dashboardPrefs.expanded[id]===true;}
    function loadDashboardPrefs(){
        // Read on startup, storage events, and when returning to a visible tab.
        // If storage is unavailable, retain the current session's choices.
        var raw;
        try{raw=window.localStorage.getItem(DASH_PREF_KEY);}
        catch(_){dashboardPrefsLoaded=true;dashboardPrefsSaved=false;dashboardMenuDirty=true;return;}
        if(dashboardPrefsLoaded&&raw===dashboardPrefsRaw)return;
        dashboardPrefsLoaded=true;dashboardPrefsRaw=raw;dashboardPrefs=decodeDashboardPrefs(raw);
        dashboardPrefsSaved=true;dashboardLayoutDirty=true;dashboardMenuDirty=true;
    }
    function saveDashboardPrefs(){
        var raw=JSON.stringify(dashboardPrefs);
        dashboardPrefsSaved=writeShared(DASH_PREF_KEY,raw);
        if(dashboardPrefsSaved)dashboardPrefsRaw=raw;
        dashboardLayoutDirty=true;dashboardMenuDirty=true;tick();
    }
    function setDashboardExpanded(id,open){
        if(DASH_EXPAND.indexOf(id)===-1||!dashboardVisible(id)||dashboardPrefs.expanded[id]===open)return;
        dashboardPrefs.expanded[id]=open;saveDashboardPrefs();
    }
    function dashboardMode(){
        var raw=JSON.stringify(dashboardPrefs);
        for(var i=0;i<3;i++){
            var mode=['default','compact','full'][i];
            if(raw===JSON.stringify(dashboardPreset(mode)))return mode;
        }
        return 'custom';
    }
    function makeDashboardCustomize(head,parent){
        var button=el('button','dbn264-customize-toggle','⚙ Customize dashboard',head);
        button.setAttribute('type','button');button.setAttribute('aria-controls',ID+'-customize');button.setAttribute('aria-expanded','false');
        button.setAttribute('title','Choose which Live on DBN sections appear in your browser');
        var panel=el('section','dbn264-customize-panel','',parent);panel.id=ID+'-customize';panel.hidden=true;
        panel.setAttribute('aria-label','Customize Live on DBN dashboard');
        var top=el('div','dbn264-customize-head','',panel);
        el('div','dbn227-label','Dashboard layout',top);
        var summary=el('span','dbn264-customize-status','',top);
        var presets=el('div','dbn264-presets','',panel);
        presets.setAttribute('role','group');presets.setAttribute('aria-label','Dashboard layout presets');
        var presetButtons={};
        [['compact','Compact view'],['full','Full view'],['default','Reset to default']].forEach(function(item){
            var b=el('button','dbn264-preset',item[1],presets);b.setAttribute('type','button');
            b.setAttribute('data-preset',item[0]);b.setAttribute('title',item[0]==='compact'?'Essential live information; optional panels collapsed':item[0]==='full'?'Show every section and expand the main optional panels':'Restore the original layout and collapsed panels');
            presetButtons[item[0]]=b;
            b.onclick=function(){dashboardPrefs=dashboardPreset(item[0]);saveDashboardPrefs();};
        });
        var label=el('div','dbn264-customize-label','Visible sections',panel);
        var rows=el('div','dbn264-customize-list','',panel),items={};
        DASH_SECTIONS.forEach(function(def){
            var id=def[0],name=def[1],b=el('button','dbn264-section-choice','',rows);
            b.setAttribute('type','button');b.setAttribute('data-section',id);b.setAttribute('aria-label','Show '+name);
            el('span','dbn264-choice-name',name,b);
            var state=el('span','dbn264-choice-state','Shown',b);
            items[id]={button:b,state:state};
            b.onclick=function(){dashboardPrefs.visible[id]=!dashboardVisible(id);saveDashboardPrefs();};
        });
        var foot=el('div','dbn264-customize-foot','',panel);
        fields.customize={button:button,panel:panel,presets:presetButtons,items:items,summary:summary,foot:foot};
        button.onclick=function(){dashboardCustomizeOpen=!dashboardCustomizeOpen;dashboardMenuDirty=true;tick();};
        panel.onkeydown=function(e){if(e.key==='Escape'){dashboardCustomizeOpen=false;dashboardMenuDirty=true;tick();if(typeof button.focus==='function')button.focus();}};
    }
    function renderDashboardCustomize(){
        if(!dashboardMenuDirty)return;
        var f=fields.customize,mode=dashboardMode(),shown=DASH_SECTIONS.filter(function(def){return dashboardVisible(def[0]);}).length;
        setHidden(f.panel,!dashboardCustomizeOpen);setAttr(f.button,'aria-expanded',String(dashboardCustomizeOpen));
        set(f.summary,(mode==='custom'?'Custom layout':mode==='compact'?'Compact view':mode==='full'?'Full view':'Default layout')+' · '+shown+' / '+DASH_SECTIONS.length+' optional sections');
        Object.keys(f.presets).forEach(function(key){setAttr(f.presets[key],'aria-pressed',String(mode===key));});
        DASH_SECTIONS.forEach(function(def){var id=def[0],item=f.items[id],visible=dashboardVisible(id);setAttr(item.button,'aria-pressed',String(visible));set(item.state,visible?'Shown':'Hidden');});
        set(f.foot,(dashboardPrefsSaved?'Saved in this browser · shared across DBN rooms on this site.':'Browser settings could not be saved · choices apply to this page only.')+' The network audience count stays visible.');
        dashboardMenuDirty=false;
    }
    function applyDashboardLayout(){
        if(dashboardLayoutDirty){
            var l=fields.layout;
            Object.keys(l.sections).forEach(function(id){l.sections[id].forEach(function(node){setHidden(node,!dashboardVisible(id));});});
            var left=dashboardVisible('rank')||dashboardVisible('channelHistory')||dashboardVisible('networkHistory');
            setHidden(l.rankCell,!left);setAttr(l.grid,'data-layout',left?'two':'single');
            var channels=dashboardVisible('topChannels'),spotlight=dashboardVisible('spotlight');
            setHidden(l.discovery,!channels&&!spotlight);
            setAttr(l.discovery,'data-layout',channels&&spotlight?'two':'single');
            // These states are effective (visible + expanded). A hidden
            // panel preserves the saved expansion but never polls while hidden.
            programBoard.open=dashboardExpanded('programBoard');
            recordBookOpen=dashboardExpanded('recordBook');
            heatOpen=dashboardExpanded('heatmap');
            dashboardLayoutDirty=false;
        }
        renderDashboardCustomize();
    }
    function dashboardPreferenceSummary(){
        return {mode:dashboardMode(),menuOpen:dashboardCustomizeOpen,saved:dashboardPrefsSaved,
            hidden:DASH_SECTIONS.filter(function(d){return !dashboardVisible(d[0]);}).map(function(d){return d[0];}),
            expanded:DASH_EXPAND.filter(function(id){return dashboardExpanded(id);})};
    }
    var serverMeta = null, statsCache = null, statsQueue = null, statsDirty = true;
    var queueObserver = null, lastStatsAt = 0;
    var cycleDirty = true, cycleCache = null, networkCache = null, networkBusy = false, networkRetryAt = 0, networkError = false;
    var NET_KEY='dbnPublicNetworkDirectoryV2', LEASE_KEY='dbnPublicNetworkDirectoryLeaseV2', FRESH_MS=60000, CONFIRM_MS=15000, STALE_MS=900000, SPOT_MAX_AGE=75000, ROTATE_MS=300000, HISTORY_MAX_GAP=150000;
    // Store only recent aggregate DBN room counts, not viewers or identities, in same-origin browser storage.
    var TREND_KEY='dbnPublicNetworkDirectoryHistoryV1', TREND_MS=300000, TREND_MAX_GAP_MS=390000, TREND_KEEP_MS=720000, TREND_MAX_RECORDS=64;
    var trendHistory=[];
    // Keep a separate, small hourly series of aggregate counts. Older builds only prune the room-level trend key.
    var AUD_KEY='dbnPublicNetworkDirectoryAudienceV1', AUD_WINDOW_MS=3600000, AUD_KEEP_MS=3720000, AUD_MAX_RECORDS=256, AUD_GAP_MS=150000;
    var audienceHistory=[],audienceGraphCache=null,audienceGraphSource=null;
    // Separate 24-hour aggregate series. No room names, identities, or extra requests.
    // 6000 entries accommodates even sustained 15-second sampling for a full day plus a grace interval.
    var DAILY_KEY='dbnPublicNetworkDirectoryDailyAudienceV1', DAILY_WINDOW_MS=86400000, DAILY_KEEP_MS=86520000, DAILY_MAX_RECORDS=6000;
    var dailyAudienceHistory=[];
    // V229: Cloudflare provides aggregate history only. Never mix shared and local
    // series, and never use aggregate data to invent individual room counts.
    var SHARED_URL='https://dbn-audience-history.thaliquorman.workers.dev/history';
    var SHARED_ROSTER_ID='dbn97-b09acabb768b';
    var SHARED_KEY='dbnPublicNetworkDirectoryCloudHistoryV1',SHARED_LEASE_KEY='dbnPublicNetworkDirectoryCloudHistoryLeaseV1';
    var SHARED_POLL_MS=360000,SHARED_JITTER_MS=30000,SHARED_FRESH_MS=480000,SHARED_MAX_BYTES=100000,SHARED_MAX_RECORDS=1501;
    var sharedAudience=[],sharedLastAt=null,sharedFetchedAt=null,sharedRaw=null,sharedBusy=false,sharedRetryAt=0,sharedError=null;
    var historyWindowMs=AUD_WINDOW_MS,graphCacheWindowMs=null;
    // V253: optional shared 24-hour ranking; never derive room averages
    // from network totals or convert missing observations into zero viewers.
    var leaderboardMode='live',sharedLeaderboard=null,leaderboardStatus='pending';
    var LEADERBOARD_EXPECTED=1440,LEADERBOARD_MINIMUM=1080,LEADERBOARD_MAX_AGE=1200000;
    function decodeLeaderboard(payload,last){
        if(!payload||payload.version!==1||payload.windowMs!==86400000||payload.sampleIntervalMs!==60000||
           payload.expectedReadings!==LEADERBOARD_EXPECTED||payload.minReadings!==LEADERBOARD_MINIMUM||
           !Number.isSafeInteger(payload.at)||payload.at<0||payload.at%60000!==0||payload.at>last||
           !Array.isArray(payload.entries)||payload.entries.length!==DBN_ROOMS.length)return null;
        var entries=[],roomStats=new Map();
        for(var i=0;i<payload.entries.length;i++){
            var e=payload.entries[i];
            if(!Array.isArray(e)||e.length!==3||e[0]!==DBN_ROOMS[i].toLowerCase()||
               !Number.isSafeInteger(e[1])||e[1]<0||!Number.isSafeInteger(e[2])||e[2]<0||
               e[2]>LEADERBOARD_EXPECTED||e[1]>2176782335*e[2])return null;
            var stat={room:e[0],sum:e[1],readings:e[2],average:e[2]?e[1]/e[2]:null,rank:null};
            roomStats.set(e[0],stat);
            if(e[2]>=LEADERBOARD_MINIMUM&&e[1]>0)entries.push(stat);
        }
        if(payload.eligibleRooms!==entries.length)return null;
        entries.sort(function(a,b){return b.sum*a.readings-a.sum*b.readings||a.room.localeCompare(b.room);});
        entries.forEach(function(stat,i){stat.rank=i+1;});
        return {at:payload.at,eligible:entries.length,top:entries.slice(0,10),roomStats:roomStats};
    }
    function admitLeaderboard(payload,last){
        if(payload.leaderboard===undefined){leaderboardStatus='unsupported';return;}
        if(payload.leaderboard===null){leaderboardStatus='collecting';return;}
        var data=decodeLeaderboard(payload.leaderboard,last);
        if(!data){leaderboardStatus='unavailable';return;}
        if(!sharedLeaderboard||data.at>=sharedLeaderboard.at){sharedLeaderboard=data;leaderboardStatus='ready';}
    }
    // V266: rankings for the last seven completed Pacific calendar dates.
    // Shares the existing history response and makes no new visitor requests.
    var weeklyLeaderboard=null,weeklyLeaderboardStatus='pending';
    function decodeWeeklyLeaderboard(p,last){
        if(!p||p.version!==1||p.rosterId!==SHARED_ROSTER_ID||p.calendarDays!==7||p.timeZone!=='America/Los_Angeles'||p.sampleIntervalMs!==60000||
           !Number.isSafeInteger(p.at)||p.at<0||p.at>last||!Number.isSafeInteger(p.windowStart)||p.windowStart<0||
           !Number.isSafeInteger(p.windowEnd)||p.windowEnd<=p.windowStart||p.windowEnd>p.at||p.windowStart%3600000!==0||p.windowEnd%3600000!==0||
           p.at-p.windowEnd>=25*3600000||[10020,10080,10140].indexOf(p.expectedReadings)===-1||p.expectedReadings!==(p.windowEnd-p.windowStart)/60000||
           p.minReadings!==Math.ceil(.75*p.expectedReadings)||!Number.isSafeInteger(p.completedDays)||p.completedDays<0||p.completedDays>7||
           !Number.isSafeInteger(p.observedMinutes)||p.observedMinutes<0||p.observedMinutes>p.expectedReadings||p.observedMinutes>1500*p.completedDays||
           !Number.isSafeInteger(p.todayReadings)||p.todayReadings<1||[1380,1440,1500].indexOf(p.todayExpected)===-1||
           p.todayReadings>p.todayExpected||p.todayReadings>Math.floor((p.at-p.windowEnd)/60000)+1||!Array.isArray(p.entries)||p.entries.length!==DBN_ROOMS.length)return null;
        var start=heatLocal(p.windowStart),end=heatLocal(p.windowEnd),today=heatLocal(p.at);
        if(start.hour!==0||end.hour!==0||end.day-start.day!==7*86400000||today.day!==end.day)return null;
        var entries=[],maxReadings=0;
        for(var i=0;i<p.entries.length;i++){
            var e=p.entries[i];
            if(!Array.isArray(e)||e.length!==3||e[0]!==DBN_ROOMS[i].toLowerCase()||!Number.isSafeInteger(e[1])||e[1]<0||
               !Number.isSafeInteger(e[2])||e[2]<0||e[2]>p.observedMinutes||e[1]>2176782335*e[2])return null;
            maxReadings=Math.max(maxReadings,e[2]);
            if(e[2]>=p.minReadings&&e[1]>0)entries.push({room:e[0],sum:e[1],readings:e[2],average:e[1]/e[2]});
        }
        if(p.eligibleRooms!==entries.length)return null;
        // A week can exceed Number's safe range when cross-multiplying sums.
        // Use exact integer cross products on platforms with BigInt.
        entries.sort(function(a,b){
            if(typeof BigInt==='function'){
                var diff=BigInt(b.sum)*BigInt(a.readings)-BigInt(a.sum)*BigInt(b.readings);
                if(diff!==BigInt(0))return diff>BigInt(0)?1:-1;
            }else if(b.average!==a.average)return b.average-a.average;
            return a.room.localeCompare(b.room);
        });
        return {at:p.at,startDay:start.day,endDay:end.day,windowStart:p.windowStart,windowEnd:p.windowEnd,expected:p.expectedReadings,minimum:p.minReadings,
            observed:p.observedMinutes,days:p.completedDays,todayReadings:p.todayReadings,todayExpected:p.todayExpected,eligible:entries.length,maxReadings:maxReadings,top:entries.slice(0,10)};
    }
    function admitWeeklyLeaderboard(payload,last){
        if(payload.weeklyLeaderboard===undefined){weeklyLeaderboardStatus='unsupported';return;}
        if(payload.weeklyLeaderboard===null){weeklyLeaderboardStatus='collecting';return;}
        var d=decodeWeeklyLeaderboard(payload.weeklyLeaderboard,last);
        if(!d){weeklyLeaderboardStatus='unavailable';return;}
        if(!weeklyLeaderboard||d.at>=weeklyLeaderboard.at){weeklyLeaderboard=d;weeklyLeaderboardStatus='ready';}
    }
    function weeklyWindowLabel(d){
        function date(day){return new Date(day).toLocaleDateString('en-US',{timeZone:'UTC',month:'short',day:'numeric'});}
        return date(d.startDay)+' – '+date(d.endDay-86400000)+' PT';
    }
    function renderWeeklyLeaderboard(now){
        var data=weeklyLeaderboard,fresh=!!(data&&weeklyLeaderboardStatus==='ready'&&data.at<=now+30000&&now-data.at<=LEADERBOARD_MAX_AGE&&heatLocal(now).day===data.endDay);
        var top=fresh?data.top:[];
        var windowLabel=data?weeklyWindowLabel(data):'Last 7 completed days';
        set(fields.rankWindow,data?windowLabel+' · Avg. viewers · Coverage':'7 completed PT days · ≥75% data');
        setAttr(fields.rankWindow,'title',data?'Seven completed Pacific calendar dates: '+windowLabel+'. At least '+fmtNum.format(data.minimum)+' of '+fmtNum.format(data.expected)+' minute readings required per channel; current partial day excluded.':'Rank channels by average confirmed viewers in the last seven completed Pacific calendar days.');
        for(var i=0;i<fields.trends.length;i++){
            var field=fields.trends[i],entry=top[i],member=entry?catalogCache.get(entry.room):null;
            setHidden(field.link,!member);
            if(!member)continue;
            var average=leaderboardAverage(entry.average),coverage=Math.floor(100*entry.readings/data.expected);
            setAttr(field.link,'href','/r/'+encodeURIComponent(member.room));setAttr(field.link,'title',member.name+' — '+average+' average reported viewers · '+fmtNum.format(entry.readings)+' of '+fmtNum.format(data.expected)+' minute readings · '+windowLabel);
            set(field.name,member.name);set(field.count,average);
            setAttr(field.movement,'data-direction','coverage');set(field.movement,coverage+'%');
            setAttr(field.movement,'title',fmtNum.format(entry.readings)+' of '+fmtNum.format(data.expected)+' confirmed minute readings');
        }
        setHidden(fields.trendColumns[0],top.length===0);setHidden(fields.trendColumns[1],top.length<=5);
        setHidden(fields.empty,top.length>0);
        var note;
        if(fresh){
            var coverage=Math.floor(100*data.maxReadings/data.expected);
            note=data.observed<data.minimum?'Building 7-day history · '+data.days+'/7 completed dates with readings · '+coverage+'% best channel coverage (75% required) · '+fmtNum.format(data.todayReadings)+' checks today':
                'No channels meet the 75% coverage threshold with a positive reported average · best coverage '+coverage+'%';
        }else note=weeklyLeaderboardStatus==='unsupported'?'7-day rankings require Worker V1.7.7':weeklyLeaderboardStatus==='unavailable'?'Shared 7-day rankings temporarily unavailable':data?'Waiting for a fresh 7-day ranking window':'Building shared 7-day history · rankings use completed days';
        set(fields.empty,note);
        return {mode:'7d',at:data?data.at:null,eligible:fresh?data.eligible:0,shown:top.length,status:fresh?(top.length?'ready':'collecting'):data?'stale':weeklyLeaderboardStatus,
            windowStart:data?data.windowStart:null,windowEnd:data?data.windowEnd:null,expectedReadings:data?data.expected:null,minReadings:data?data.minimum:null,
            completedDays:data?data.days:0,observedMinutes:data?data.observed:0,bestCoverage:fresh?Math.floor(100*data.maxReadings/data.expected):null};
    }
    // V262: on-demand network program rankings, independent of channel history.
    var PROGRAM_BOARD_URL=SHARED_URL.replace(/\/history$/,'/program-leaderboard');
    var programBoard={open:false,data:null,busy:false,retryAt:0,error:null};
    function decodeProgramBoard(payload,now){
        if(!payload||payload.version!==1||payload.windowMs!==86400000||payload.minReadings!==5||
           !Number.isSafeInteger(payload.eligible)||payload.eligible<0||payload.eligible>DBN_ROOMS.length*15||
           !Array.isArray(payload.entries)||payload.entries.length!==Math.min(10,payload.eligible))throw Error('Unexpected program rankings');
        if(payload.at===null&&payload.eligible===0)return {at:null,eligible:0,entries:[]};
        if(!Number.isSafeInteger(payload.at)||payload.at<0||payload.at>now+30000)throw Error('Invalid program ranking time');
        var keys=new Set(),prior=Infinity;
        var entries=payload.entries.map(function(e){
            if(!Array.isArray(e)||e.length!==7||!catalogCache.has(e[0])||typeof e[1]!=='string'||!e[1]||e[1].length>4096||
               e[1].trim()!==e[1]||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(e[1])||
               !Number.isSafeInteger(e[2])||e[2]<0||e[2]>payload.at||payload.at-e[2]>=86400000||
               !Number.isSafeInteger(e[3])||e[3]<5||e[3]>Math.floor(Number.MAX_SAFE_INTEGER/2176782335)||
               !Number.isSafeInteger(e[4])||e[4]<=0||!Number.isSafeInteger(e[5])||e[5]<=0||e[5]>2176782335||
               e[4]<e[5]||e[4]>e[5]*e[3]||!Number.isSafeInteger(e[6])||e[6]<0||e[6]>e[2]||payload.at-e[6]>=86400000)throw Error('Invalid program rank');
            var key=e[0]+'\n'+historyProgramKey(e[1]),avg=e[4]/e[3];
            if(keys.has(key)||avg>prior)throw Error('Invalid program order');
            keys.add(key);prior=avg;return {room:e[0],title:e[1],seen:e[2],n:e[3],avg:avg,peak:e[5],measured:e[6]};
        });
        // The Worker is responsible for ranking; the client also excludes
        // a known ad even when stricter local title normalization identifies it.
        return {at:payload.at,eligible:payload.eligible,entries:entries.filter(function(e){return !isHistoryCommercial(e.room,e.title);})};
    }
    async function refreshProgramBoard(now){
        if(!programBoard.open||programBoard.busy||now<programBoard.retryAt||document.hidden||typeof window.fetch!=='function')return;
        programBoard.busy=true;programBoard.retryAt=now+SHARED_POLL_MS;
        var controller=typeof AbortController==='function'?new AbortController():null;
        var timeout=controller?setTimeout(function(){controller.abort();},12000):null;
        try{
            var resp=await window.fetch(PROGRAM_BOARD_URL,{method:'GET',mode:'cors',credentials:'omit',cache:'default',redirect:'error',signal:controller?controller.signal:undefined});
            if(resp.status===404){programBoard.error='unsupported';return;}
            if(!resp.ok)throw Error('Program rankings HTTP '+resp.status);
            var raw=await resp.text();
            if(raw.length>300000)throw Error('Program ranking response too large');
            var data=decodeProgramBoard(JSON.parse(raw),Date.now());
            if(programBoard.data&&programBoard.data.at!==null&&(data.at===null||data.at<programBoard.data.at))throw Error('Older program ranking response');
            programBoard.data=data;programBoard.error=null;
        }catch(_){programBoard.error='unavailable';}
        finally{if(timeout!==null)clearTimeout(timeout);programBoard.busy=false;tick();}
    }
    function makeProgramBoard(parent){
        var box=el('div','dbn262-program-board','',parent);
        var toggle=el('button','dbn262-program-toggle','',box);
        toggle.setAttribute('type','button');toggle.setAttribute('aria-expanded','false');
        toggle.setAttribute('aria-controls',ID+'-program-board');
        el('span','dbn227-label','Top 10 DBN programs',toggle);
        var toggleNote=el('span','dbn262-toggle-note','View most watched programs ▾',toggle);
        var body=el('div','dbn262-program-body','',box);body.id=ID+'-program-board';body.hidden=true;
        var meta=el('div','dbn262-program-meta','Ranked by average viewers · 5+ confirmed readings · last reported within 24 hours',body);
        var state=el('div','dbn262-program-status','Waiting for confirmed readings',body);
        var list=el('div','dbn262-program-list','',body);
        var columns=[el('div','dbn262-program-column','',list),el('div','dbn262-program-column','',list)],rows=[];
        for(var i=0;i<10;i++){
            var link=el('a','dbn262-program-row'+(i<3?' dbn262-program-medal-'+(i+1):''),'',columns[Math.floor(i/5)]);link.hidden=true;
            var rank=el('span','dbn262-program-rank',String(i+1)+'.',link);
            var titles=el('span','dbn262-program-titles','',link);
            var title=el('span','dbn262-program-title','',titles),channel=el('span','dbn262-program-channel','',titles);
            var stats=el('span','dbn262-program-stats','',link);
            rows.push({link:link,rank:rank,title:title,channel:channel,avg:el('span','dbn262-program-avg','',stats),details:el('span','dbn262-program-details','',stats)});
        }
        var note=el('div','dbn262-program-foot','Observed title reports only · known commercials and identified short ad breaks excluded',body);
        fields.programBoard={box:box,toggle:toggle,toggleNote:toggleNote,body:body,meta:meta,state:state,columns:columns,rows:rows,note:note};
        toggle.onclick=function(){setDashboardExpanded('programBoard',!programBoard.open);};
    }
    function renderProgramBoard(now){
        var f=fields.programBoard,d=programBoard.data;
        setAttr(f.toggle,'aria-expanded',String(programBoard.open));
        set(f.toggleNote,programBoard.open?'Hide rankings ▴':'View most watched programs ▾');setHidden(f.body,!programBoard.open);
        if(!programBoard.open)return {open:false};
        refreshProgramBoard(now);
        var fresh=!!(d&&d.at!==null&&d.at<=now+30000&&now-d.at<=SHARED_FRESH_MS),top=fresh?d.entries:[];
        var label=fresh?((d.entries.length?d.entries.length+' of '+d.eligible+' qualifying programs':'No programs yet meet the 5-reading threshold')+' · as of '+new Date(d.at).toLocaleTimeString([],{hour:'numeric',minute:'2-digit',hour12:true})+(programBoard.error?' · Refresh unavailable':'')):
            programBoard.busy?'Loading shared program rankings…':programBoard.error==='unsupported'?'Requires Audience History Worker V1.7.4':programBoard.error?'Program rankings temporarily unavailable':d&&d.at!==null?'Program rankings stale · waiting for fresh reports':'Building shared rankings · awaiting confirmed program readings';
        set(f.state,label);
        setHidden(f.columns[0],top.length===0);setHidden(f.columns[1],top.length<=5);
        for(var i=0;i<f.rows.length;i++){
            var row=f.rows[i],e=top[i];setHidden(row.link,!e);
            if(!e)continue;
            var member=catalogCache.get(e.room),avg=leaderboardAverage(e.avg);
            set(row.title,e.title);set(row.channel,member.name+' ↗');set(row.avg,avg+' avg');
            set(row.details,'Peak '+fmtNum.format(e.peak)+' · '+fmtNum.format(e.n)+' readings');
            setAttr(row.link,'href','/r/'+encodeURIComponent(member.room));
            setAttr(row.link,'title',e.title+' — '+member.name+' · Last reported '+new Date(e.seen).toLocaleString()+' · '+avg+' average reported viewers · '+e.n+' confirmed readings');
        }
        return {open:true,at:d?d.at:null,shown:top.length,eligible:fresh?d.eligible:0,status:fresh?'ready':programBoard.busy?'loading':programBoard.error||'collecting'};
    }
    function makeLeaderboardToggle(parent){
        var group=el('div','dbn253-leaderboard-toggle','',parent);
        group.setAttribute('role','group');group.setAttribute('aria-label','Top 10 ranking time range');
        fields.leaderboardButtons=['live','24h','7d'].map(function(mode){
            var button=el('button','dbn253-leaderboard-button',mode==='live'?'Live':mode==='24h'?'24h':'7 Days',group);
            button.setAttribute('type','button');
            button.setAttribute('title',mode==='live'?'Rank by latest reported viewers':mode==='24h'?'Rank by average reported viewers over the latest completed 24-hour window':'Rank by average reported viewers in the last seven completed Pacific calendar days');
            button.onclick=function(){if(leaderboardMode!==mode){leaderboardMode=mode;tick();}};
            return button;
        });
    }
    function leaderboardAverage(value){
        return value>0&&value<0.05?'<0.1':value.toLocaleString(undefined,{minimumFractionDigits:1,maximumFractionDigits:1});
    }
    function render24hLeaderboard(now){
        var data=sharedLeaderboard,fresh=!!(data&&data.at<=now+30000&&now-data.at<=LEADERBOARD_MAX_AGE);
        var top=fresh?data.top:[];
        set(fields.rankWindow,fresh?'Coverage · Avg. viewers · as of '+new Date(data.at).toLocaleTimeString([],{hour:'numeric',minute:'2-digit',hour12:true}):'Avg. viewers · ≥75% data');
        setAttr(fields.rankWindow,'title',fresh?'Window ending '+new Date(data.at).toLocaleString()+'; '+data.eligible+' eligible rooms. Averages use confirmed observations only. Coverage is reported minute readings out of 1,440.':'Shared 24-hour rankings require at least 1,080 of 1,440 minute readings per channel.');
        for(var i=0;i<fields.trends.length;i++){
            var field=fields.trends[i],entry=top[i],member=entry?catalogCache.get(entry.room):null;
            setHidden(field.link,!member);
            if(!member)continue;
            var average=leaderboardAverage(entry.average),coverage=Math.floor(100*entry.readings/LEADERBOARD_EXPECTED);
            var tip=member.name+' — '+average+' average reported viewers · '+entry.readings+' of '+LEADERBOARD_EXPECTED+' minute readings · window ending '+new Date(data.at).toLocaleString();
            setAttr(field.link,'href','/r/'+encodeURIComponent(member.room));setAttr(field.link,'title',tip);
            set(field.name,member.name);set(field.count,average);
            setAttr(field.movement,'data-direction','coverage');set(field.movement,coverage+'%');
            setAttr(field.movement,'title',entry.readings+' of '+LEADERBOARD_EXPECTED+' confirmed minute readings');
        }
        setHidden(fields.trendColumns[0],top.length===0);setHidden(fields.trendColumns[1],top.length<=5);
        setHidden(fields.empty,top.length>0);
        var note=fresh?'No channels meet the 24h coverage threshold with reported viewers.':data?'24h rankings are stale · waiting for a fresh shared window':leaderboardStatus==='unsupported'?'24h rankings require Worker V1.7':leaderboardStatus==='unavailable'?'Shared 24h rankings temporarily unavailable':'Building shared 24h rankings · first full snapshot takes about 5 successful checks';
        set(fields.empty,note);
        return {mode:'24h',at:data?data.at:null,eligible:fresh?data.eligible:0,shown:top.length,stale:!!data&&!fresh,status:fresh?'ready':data?'stale':leaderboardStatus};
    }
    // V263: record cards use the existing shared history payload, including its
    // cross-tab cache and fetch cadence. No new request is made on expand.
    var recordBookOpen=false,recordBookData=null,recordBookStatus='collecting';
    // V265: a compact personal record underneath the current channel ranks.
    // Existing shared /history supplies all records; no extra client fetch.
    var individualRecords=null,individualRecordStatus='collecting',INDIVIDUAL_BADGE_MS=600000;
    function admitIndividualRecords(payload,last){
        var b=payload.channelRecords;
        if(b===undefined){individualRecordStatus='unsupported';return;}
        if(b===null){individualRecordStatus='collecting';return;}
        function minute(t){return Number.isSafeInteger(t)&&t>=0&&t<=b.at&&t%60000===0;}
        if(!b||b.version!==1||b.rosterId!==SHARED_ROSTER_ID||!Number.isSafeInteger(b.at)||b.at<0||b.at>last||
           !Number.isSafeInteger(b.seededGroups)||b.seededGroups<0||b.seededGroups>=(1<<Math.ceil(DBN_ROOMS.length/10))||
           !Array.isArray(b.entries)||b.entries.length!==DBN_ROOMS.length){
            individualRecordStatus='unavailable';return;
        }
        var rooms=new Map();
        for(var i=0;i<b.entries.length;i++){
            var e=b.entries[i],seeded=!!(b.seededGroups&(1<<Math.floor(i/10)));
            if(!Array.isArray(e)||e.length!==5||e[0]!==DBN_ROOMS[i].toLowerCase()||!Number.isSafeInteger(e[1])||e[1]<0||e[1]>2176782335||
               (e[1]===0?(e[2]!==null||e[3]!==null||e[4]!==null):
                (!minute(e[2])||!minute(e[3])||e[3]>e[2]||!(e[4]===null||e[4]===e[2]&&seeded)))){
                individualRecordStatus='unavailable';return;
            }
            rooms.set(e[0],{peak:e[1]||null,at:e[2],since:e[3],newAt:e[4],seeded:seeded});
        }
        if(individualRecords&&b.at<individualRecords.at)return;
        individualRecords={at:b.at,rooms:rooms};individualRecordStatus='ready';
    }
    function makeIndividualRecord(parent){
        var box=el('section','dbn265-individual-record','',parent);box.setAttribute('aria-label','Current channel audience record');
        var heading=el('div','dbn265-individual-head','',box);
        el('span','dbn227-label','Channel audience record',heading);
        var badge=el('span','dbn265-new-record','NEW AUDIENCE RECORD',heading);badge.hidden=true;
        var headline=el('div','dbn265-individual-headline','',box);
        var peak=el('div','dbn265-individual-peak','—',headline);
        var date=el('div','dbn265-individual-date','Awaiting confirmed readings',headline);
        var current=el('div','dbn265-individual-current','',box);
        var count=el('span','dbn265-individual-count','',current);
        var percent=el('span','dbn265-individual-percent','',current);
        var meter=el('div','dbn265-individual-meter','',box);meter.hidden=true;meter.setAttribute('role','img');
        var fill=el('div','dbn265-individual-fill','',meter);
        var note=el('div','dbn265-individual-note','',box);
        fields.individualRecord={box:box,badge:badge,peak:peak,date:date,current:current,count:count,percent:percent,meter:meter,fill:fill,note:note};
    }
    function renderIndividualRecord(network,now){
        var f=fields.individualRecord,r=network.currentRank,key=string(r&&r.room).toLowerCase();
        var visible=dashboardVisible('rank')&&catalogCache.has(key);
        setHidden(f.box,!visible);
        if(!visible)return {room:key,status:catalogCache.has(key)?'hidden':'outside-roster'};
        var data=individualRecords,e=data?data.rooms.get(key):null,peak=e?e.peak:null;
        var fresh=!!(data&&individualRecordStatus==='ready'&&now-data.at<=SHARED_FRESH_MS&&data.at<=now+30000);
        var live=!!(network.available&&!network.stale&&!networkError&&Number.isSafeInteger(r.count)&&r.count>=0);
        var current=live?r.count:null;
        var event=!!(fresh&&e&&e.seeded&&e.newAt!==null&&now>=e.newAt-30000&&now-e.newAt<INDIVIDUAL_BADGE_MS);
        setHidden(f.badge,!event);setAttr(f.box,'data-record',event?'new':'normal');
        var meter=!!(fresh&&e&&e.seeded&&peak&&live),ratio=meter?current/peak*100:null;
        set(f.peak,peak===null?'—':fmtNum.format(peak)+' viewers');
        set(f.date,peak!==null?recordClock(e.at):individualRecordStatus==='unsupported'?'Requires Worker V1.7.6':'Awaiting confirmed readings');
        set(f.count,live?'Current reported: '+fmtNum.format(current):'Current viewers not reported');
        set(f.percent,meter?ratio>100?'Awaiting confirmation':Math.round(ratio)+'% of record':'');
        setHidden(f.meter,!meter);
        if(meter){
            var width=Math.min(100,Math.max(0,ratio));
            setAttr(f.fill,'style','width:'+width.toFixed(2)+'%');
            setAttr(f.meter,'aria-label',fmtNum.format(current)+' current reported viewers of '+fmtNum.format(peak)+' recorded peak'+(ratio>100?'; higher count awaiting shared confirmation':''));
        }
        var note=!fresh?(data?'Last known record · awaiting shared refresh':individualRecordStatus==='unavailable'?'Shared channel records unavailable':individualRecordStatus==='unsupported'?'Update the Audience History Worker to enable records':'Building shared channel records'):
            !e||!e.seeded?'Building historical record · provisional':peak===null?'No positive viewer readings yet':ratio!==null&&ratio>100?'Above the recorded peak · waiting for a confirmed shared reading':'Observed readings since '+recordClock(e.since);
        set(f.note,note);
        return {room:key,status:!fresh?(data?'last-known':individualRecordStatus):!e||!e.seeded?'seeding':peak===null?'collecting':'ready',peak:peak,peakAt:e?e.at:null,since:e?e.since:null,current:current,percent:ratio,newRecord:event,newRecordAt:e?e.newAt:null};
    }
    function admitRecordBook(payload,last){
        var b=payload.recordBook,c=payload.channelRecord;
        if(b===undefined){recordBookStatus='unsupported';return;}
        if(b===null){recordBookStatus='collecting';return;}
        function time(t){return Number.isSafeInteger(t)&&t>=0&&t<=last;}
        function count(n,max){return Number.isSafeInteger(n)&&n>=0&&n<=max;}
        function pair(p,max){return Array.isArray(p)&&p.length===2&&count(p[0],max)&&time(p[1])&&p[1]>=b.since;}
        function day(d){if(typeof d!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d))return false;var t=Date.parse(d+'T00:00:00Z');return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===d;}
        if(!b||b.version!==1||b.rosterId!==SHARED_ROSTER_ID||!time(b.at)||!time(b.since)||b.since>b.at||
           !pair(b.networkPeak,Number.MAX_SAFE_INTEGER)||!pair(b.activePeak,DBN_ROOMS.length)||
           b.networkPeak[1]>b.at||b.activePeak[1]>b.at||!(b.dayThrough===null||day(b.dayThrough))){
            recordBookStatus='unavailable';return;
        }
        var d=b.bestDay,validDay=d===null?b.daySince===null:day(b.daySince)&&Array.isArray(d)&&d.length===4&&day(d[0])&&
            b.daySince<=d[0]&&day(b.dayThrough)&&d[0]<b.dayThrough&&count(d[1],Number.MAX_SAFE_INTEGER)&&[1380,1440,1500].indexOf(d[3])!==-1&&
            Number.isSafeInteger(d[2])&&d[2]>=Math.ceil(.9*d[3])&&d[2]<=d[3];
        if(!validDay){recordBookStatus='unavailable';return;}
        var channel=null;
        if(c&&c.version===1&&time(c.since)&&Array.isArray(c.peak)&&c.peak.length===3&&catalogCache.has(c.peak[0])&&
           count(c.peak[1],2176782335)&&c.peak[1]>0&&time(c.peak[2])&&c.since<=c.peak[2])channel=c;
        if(recordBookData&&recordBookData.book.at>b.at)return;
        recordBookData={book:b,channel:channel};recordBookStatus='ready';
    }
    // V267: latest confirmed new high per channel, using the existing shared records.
    var RECENT_RECORD_WINDOW_MS=86400000,RECENT_RECORD_LIMIT=5;
    function makeRecentRecordBreakers(parent){
        var root=el('section','dbn267-recent-records','',parent);
        root.setAttribute('aria-label','Recent record breakers');
        var head=el('div','dbn267-record-head','',root);
        el('span','dbn227-label','Recent Record Breakers',head);
        var summary=el('span','dbn267-record-summary','Past 24 hours',head);
        var empty=el('div','dbn267-record-empty','Waiting for confirmed channel records',root);
        var rows=el('div','dbn267-record-grid','',root),items=[];
        for(var i=0;i<RECENT_RECORD_LIMIT;i++){
            var row=el('a','dbn267-record-row','',rows);row.hidden=true;
            var main=el('div','dbn267-record-main','',row);
            var name=el('span','dbn267-record-name','',main);
            var age=el('span','dbn267-record-age','',main);
            var value=el('span','dbn267-record-viewers','',row);
            items.push({row:row,name:name,age:age,value:value});
        }
        fields.recentRecordBreakers={root:root,summary:summary,empty:empty,items:items};
    }
    function renderRecentRecordBreakers(now){
        var f=fields.recentRecordBreakers,data=individualRecords;
        var fresh=!!(data&&individualRecordStatus==='ready'&&now-data.at<=SHARED_FRESH_MS&&data.at<=now+30000);
        var events=[];
        if(fresh)data.rooms.forEach(function(e,room){
            if(e.seeded&&e.peak!==null&&e.newAt!==null&&e.newAt>now-RECENT_RECORD_WINDOW_MS&&e.newAt<=now+30000&&catalogCache.has(room))
                events.push({room:room,peak:e.peak,at:e.newAt});
        });
        events.sort(function(a,b){return b.at-a.at||a.room.localeCompare(b.room);});
        var shown=events.slice(0,RECENT_RECORD_LIMIT);
        set(f.summary,events.length>RECENT_RECORD_LIMIT?'Past 24 hours · '+shown.length+' of '+events.length+' channels':'Past 24 hours');
        var message=fresh?'No confirmed new channel records in the last 24 hours.':
            individualRecordStatus==='unsupported'?'Requires Audience History Worker V1.7.6 or later.':
            individualRecordStatus==='unavailable'?'Shared channel records temporarily unavailable.':
            data?'Waiting for fresh shared record data.':'Collecting confirmed channel records.';
        set(f.empty,message);setHidden(f.empty,shown.length>0);
        f.items.forEach(function(item,i){
            var event=shown[i],member=event?catalogCache.get(event.room):null;
            setHidden(item.row,!event);
            if(!event)return;
            set(item.name,member.name);set(item.value,fmtNum.format(event.peak)+(event.peak===1?' viewer':' viewers'));
            set(item.age,recentProgramAge(event.at,now));
            setAttr(item.row,'href','/r/'+encodeURIComponent(member.room));
            setAttr(item.row,'title','Confirmed new audience high · '+recordClock(event.at));
        });
        return {status:fresh?'ready':individualRecordStatus==='ready'?'stale':individualRecordStatus,at:fresh?data.at:null,total:events.length,entries:shown};
    }
    // V268: read-only diagnostics for the already validated directory and shared history.
    // Opening this panel never initiates a request, changes a polling lease, or writes settings.
    var dataHealthOpen=false,dataHealthCoverageCache=null,dataHealthCoverageSeries=null;
    // V269: on-demand CSV export of existing validated, shared audience data.
    // No additional data fetching, persistent writes, room requests, or polling.
    var AUD_EXPORT_MINUTE=60000,AUD_EXPORT_HOUR=3600000,AUD_EXPORT_MINUTES=1440,AUD_EXPORT_HOURS=168;
    var AUD_EXPORT_FORMAT=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZoneName:'short'});
    var audienceExportFailure=false;
    function exportPacific(at){
        var pieces={};AUD_EXPORT_FORMAT.formatToParts(new Date(at)).forEach(function(p){if(p.type!=='literal')pieces[p.type]=p.value;});
        return pieces.year+'-'+pieces.month+'-'+pieces.day+' '+pieces.hour+':'+pieces.minute+' '+pieces.timeZoneName;
    }
    function exportIso(at){return at===null||at===undefined?'':new Date(at).toISOString();}
    function exportDecimal(value){return value===null||value===undefined?'':value.toFixed(2);}
    function exportCsvCell(value){
        if(value===null||value===undefined)return '';
        var s=String(value);
        return /[",\r\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;
    }
    function exportCSV(now){
        if(sharedLastAt===null||!sharedAudience.length)return null;
        var latest=sharedLastAt,snapshotState=sharedHistoryFresh(now)?(sharedError?'recent_with_refresh_warning':'recent'):'last_known_stale';
        var generated=exportIso(now),latestISO=exportIso(latest),received=exportIso(sharedFetchedAt);
        var minuteEnd=Math.floor(latest/AUD_EXPORT_MINUTE)+1,minuteStart=minuteEnd-AUD_EXPORT_MINUTES;
        // End at the beginning of the latest sampled hour, so all 168 buckets
        // are complete elapsed UTC hours, including across Pacific DST changes.
        var hourEnd=Math.floor(latest/AUD_EXPORT_HOUR),hourStart=hourEnd-AUD_EXPORT_HOURS;
        var minutes=new Map();sharedAudience.forEach(function(r){minutes.set(Math.floor(r.at/AUD_EXPORT_MINUTE),r);});
        var hourly=heatArchive||rawHeatHours(),hours=new Map(hourly.map(function(row){return [row[0],row];}));
        var hourlySource=heatArchive?'shared_hourly_archive':'shared_raw_minutes_only';
        var rows=[],summaries=[],minuteSum=0,minuteCount=0,minutePeak=null,minuteLow=null,
            hourSum=0,hourCount=0,hourPeak=null,hourLow=null;
        var columns=['record_type','window','bucket_start_utc','bucket_end_exclusive_utc','bucket_start_pacific',
            'actual_sample_at_utc','observed_minute_readings','expected_minute_readings','missing_minute_readings',
            'coverage_percent','viewer_readings_sum','average_viewers','highest_minute_viewers','lowest_minute_viewers',
            'highest_hourly_average_viewers','lowest_hourly_average_viewers','coverage_status','source',
            'snapshot_state','latest_shared_sample_utc','last_snapshot_received_utc','report_generated_utc'];
        function makeRow(kind,window,start,end,sample,count,expected,sum,peak,low,hp,hl,source){
            var observed=count>0,status=count===expected?'complete':observed?'partial':'missing';
            // Numeric zeros are retained for actual readings; missing viewer
            // values are left empty, including the aggregate sum/average.
            return [kind,window,exportIso(start),exportIso(end),exportPacific(start),exportIso(sample),
                count,expected,expected-count,exportDecimal(count/expected*100),observed?sum:'',
                observed?exportDecimal(sum/count):'',peak===null?'':peak,low===null?'':low,
                exportDecimal(hp),exportDecimal(hl),status,source,snapshotState,latestISO,received,generated];
        }
        for(var m=minuteStart;m<minuteEnd;m++){
            var r=minutes.get(m),a=m*AUD_EXPORT_MINUTE;
            if(r){
                minuteCount++;minuteSum+=r.total;
                minutePeak=minutePeak===null?r.total:Math.max(minutePeak,r.total);
                minuteLow=minuteLow===null?r.total:Math.min(minuteLow,r.total);
            }
            rows.push(makeRow('minute','24h_minutes',a,a+AUD_EXPORT_MINUTE,r?r.at:null,r?1:0,1,r?r.total:0,r?r.total:null,r?r.total:null,null,null,'shared_minute_readings'));
        }
        for(var h=hourStart;h<hourEnd;h++){
            var bucket=hours.get(h),start=h*AUD_EXPORT_HOUR,count=bucket?bucket[1]:0,sum=bucket?bucket[2]:0,avg=count?sum/count:null;
            if(count){
                hourCount+=count;hourSum+=sum;hourPeak=hourPeak===null?avg:Math.max(hourPeak,avg);hourLow=hourLow===null?avg:Math.min(hourLow,avg);
            }
            // The hourly archive stores counts and sums, not minute extremes.
            rows.push(makeRow('hour','7d_completed_hours',start,start+AUD_EXPORT_HOUR,null,count,60,sum,null,null,avg,avg,hourlySource));
        }
        summaries.push(makeRow('summary','24h_minutes',minuteStart*AUD_EXPORT_MINUTE,minuteEnd*AUD_EXPORT_MINUTE,null,minuteCount,AUD_EXPORT_MINUTES,minuteSum,minutePeak,minuteLow,null,null,'shared_minute_readings'));
        summaries.push(makeRow('summary','7d_completed_hours',hourStart*AUD_EXPORT_HOUR,hourEnd*AUD_EXPORT_HOUR,null,hourCount,AUD_EXPORT_HOURS*60,hourSum,null,null,hourPeak,hourLow,hourlySource));
        var lines=[columns].concat(summaries,rows).map(function(row){return row.map(exportCsvCell).join(',');});
        return {filename:'DBN-Audience-Report-'+latestISO.replace(/[:.]/g,'-')+'.csv',csv:'\uFEFF'+lines.join('\r\n')+'\r\n',
            minuteReadings:minuteCount,hourlyReadings:hourCount,hourlySource:hourlySource,snapshotState:snapshotState};
    }
    function exportSupported(){return typeof Blob==='function'&&typeof URL!=='undefined'&&typeof URL.createObjectURL==='function'&&typeof URL.revokeObjectURL==='function'&&document.body;}
    function downloadAudienceCSV(){
        if(!exportSupported()||sharedLastAt===null||!sharedAudience.length)return;
        var url=null,link=null;
        try{
            var report=exportCSV(Date.now());if(!report)return;
            url=URL.createObjectURL(new Blob([report.csv],{type:'text/csv;charset=utf-8'}));
            link=el('a','','',document.body);link.setAttribute('href',url);link.setAttribute('download',report.filename);link.hidden=true;
            link.click();
            audienceExportFailure=false;set(fields.audienceExportStatus,'CSV download requested.');
        }catch(_){
            audienceExportFailure=true;set(fields.audienceExportStatus,'CSV download could not be started. Try again.');
        }finally{
            if(link)link.remove();
            // Keep the Blob URL alive long enough for the browser to begin saving.
            if(url){var savedUrl=url;window.setTimeout(function(){URL.revokeObjectURL(savedUrl);},30000);}
        }
        renderAudienceExport(Date.now());
    }
    function makeAudienceExport(parent){
        fields.audienceExport=el('button','dbn269-export-button','Export CSV',parent);
        fields.audienceExport.setAttribute('type','button');
        fields.audienceExport.setAttribute('aria-label','Download DBN shared audience report as CSV');
        fields.audienceExportStatus=el('span','dbn269-export-status','',parent);
        fields.audienceExportStatus.setAttribute('role','status');fields.audienceExportStatus.setAttribute('aria-live','polite');
        fields.audienceExport.onclick=downloadAudienceCSV;
    }
    function renderAudienceExport(now){
        var b=fields.audienceExport,available=sharedLastAt!==null&&sharedAudience.length>0,supported=!!exportSupported(),disabled=!available||!supported;
        if(b.disabled!==disabled)b.disabled=disabled;
        set(b,audienceExportFailure?'CSV failed':'Export CSV');
        setAttr(b,'title',!supported?'CSV download is not supported in this browser':!available?'Waiting for validated shared audience readings':audienceExportFailure?'CSV download could not be started; click to retry':sharedHistoryFresh(now)?'Download 24 hours of minute readings and 168 completed hourly buckets as CSV':'Download last known shared data (stale snapshot) as CSV');
        return {available:available,supported:supported,latestSampleAt:sharedLastAt,source:heatArchive?'shared-hourly':sharedAudience.length?'shared-raw':'pending',lastDownloadFailed:audienceExportFailure};
    }

    // V270: sequential channel surfing in the fixed DBN lineup order.
    // Use only existing roster and validated public counts. Navigation occurs
    // solely on a deliberate button press; no room joins or additional polls.
    var SURF_KEY='dbnPublicNetworkDirectorySurfModeV1',surfMode='all',surfModeSaved=true,surfFields=null;
    // V272: use exactly the existing search Favorites list, not a second store.
    // The search bridge returns a copy, including session-only selections.
    var SURF_FAVORITES_KEY='dbnNetworkPersonalFavoritesV1',surfFavoriteLimit=256,
        surfFavoriteRaw=undefined,surfFavoriteFallback=new Set(),surfFavoriteFallbackState='local';
    function surfFavoriteKeys(rooms){
        if(!Array.isArray(rooms)||rooms.length>surfFavoriteLimit)throw Error('Invalid favorite rooms');
        var result=new Set();
        rooms.forEach(function(room){
            if(typeof room!=='string'||!/^[a-z0-9_-]{1,128}$/i.test(room))throw Error('Invalid favorite room');
            var key=room.toLowerCase();
            if(catalogCache.has(key))result.add(key);
        });
        return result;
    }
    function readSurfFavoriteRoster(){
        // Search owns the authoritative in-page set, including unsaved session choices.
        // Read-only getter does not alter storage, search filters, or UI.
        if(typeof window.__DBNReadFavoritesForSurfV272==='function'){
            try{
                var packet=window.__DBNReadFavoritesForSurfV272();
                if(packet&&packet.ready&&['local','session','invalid'].includes(packet.state)){
                    return {keys:surfFavoriteKeys(packet.rooms),state:packet.state};
                }
            }catch(_){}
        }
        // The search module may be delayed/unavailable; safely read the same
        // storage key, keeping last valid data if a later value is malformed.
        var raw;
        try{raw=window.localStorage.getItem(SURF_FAVORITES_KEY);}
        catch(_){surfFavoriteFallbackState='unavailable';return {keys:surfFavoriteFallback,state:surfFavoriteFallbackState};}
        try{
            if(raw===surfFavoriteRaw&&surfFavoriteFallbackState!=='unavailable')return {keys:surfFavoriteFallback,state:surfFavoriteFallbackState};
            surfFavoriteRaw=raw;
            if(raw===null)surfFavoriteFallback=new Set();
            else{
                if(typeof raw!=='string'||raw.length>40000)throw Error('Invalid favorites storage');
                var data=JSON.parse(raw);
                if(!data||data.version!==1)throw Error('Invalid favorites version');
                surfFavoriteFallback=surfFavoriteKeys(data.rooms);
            }
            surfFavoriteFallbackState='local';
        }catch(_){
            surfFavoriteFallbackState='invalid';
        }
        return {keys:surfFavoriteFallback,state:surfFavoriteFallbackState};
    }
    function surfFavoriteNote(data,previous,next){
        var count=data.keys.size;
        if(!count)return data.state==='invalid'||data.state==='unavailable'?'Saved favorites unavailable':'No DBN favorites · star channels in search';
        var note=!previous&&!next?'Only this favorite':count+' favorite'+(count===1?'':'s');
        if(data.state==='session')note+=' · this page only';
        else if(data.state==='invalid'||data.state==='unavailable')note+=' · last known';
        return note;
    }
    function loadSurfMode(){
        try{
            var saved=window.localStorage.getItem(SURF_KEY);
            if(surfModeSaved||['all','active','favorites'].includes(saved))surfMode=['active','favorites'].includes(saved)?saved:'all';
        }catch(_){}
    }
    function setSurfMode(mode){
        if(!['all','active','favorites'].includes(mode)||mode===surfMode)return;
        surfMode=mode;surfModeSaved=writeShared(SURF_KEY,mode);tick();
    }
    // V271: destination previews from the same validated directory snapshot.
    // Report explicit counts; only infer a zero report after two valid checks.
    function surfDestinationInfo(target,matched,fresh,confirmed,titlesFresh){
        if(!target)return null;
        var key=target.room.toLowerCase(),row=fresh?matched.get(key):null;
        var count=null,countState=fresh?'unreported':networkCache||networkError?'stale':'pending';
        if(row){
            count=row.count;countState=count>0?'active':'zero';
        }else if(fresh&&confirmed&&!networkCache.previous.active.includes(key)){
            count=0;countState='zero';
        }
        var titleRow=row&&titlesFresh?networkCache.rooms.find(function(r){return r.room.toLowerCase()===key;}):null;
        var title=titleRow?cleanDirectoryTitle(titleRow.nowPlaying):null;
        return {room:target.room,count:count,countState:countState,nowPlaying:title,
            titleState:title?'reported':!fresh?'waiting':'unreported'};
    }
    function surfCountLabel(info){
        if(!info)return '—';
        return info.count!==null?(info.count===0?'0 reported':fmtNum.format(info.count)+(info.count===1?' viewer':' viewers')):
            info.countState==='stale'?'Counts unavailable':info.countState==='pending'?'Awaiting counts':'Viewers not reported';
    }
    function surfProgramLabel(info){
        if(!info)return '—';
        return info.nowPlaying?'Now playing: '+info.nowPlaying:info.titleState==='waiting'?'Waiting for fresh program data':'Now playing not reported';
    }
    // V275: a best-effort, opt-in surfing filter. Public directory titles
    // are never treated as a source of runtime. Duration evidence comes only
    // from actual current playlist media metadata in visited DBN rooms.
    var SURF_SKIP_KEY='dbnPublicNetworkDirectorySkipCommercialsV1',
        SURF_DURATION_KEY='dbnPublicNetworkDirectorySurfDurationV1',
        SURF_AD_SECONDS=300,SURF_DURATION_LIMIT=256,SURF_DURATION_TTL=7*86400000;
    var surfSkipCommercials=false,surfSkipSaved=true,surfDurationRaw=undefined,
        surfDurationRecords=new Map(),surfShownTargets=null;
    var surfShortFormatRooms=new Set(['back-when-mtv-was-cool','metal-maniacs','sketch-comedy',
        'the-whitest-kids-u-know','best-of-snl','kids-in-the-hall','madtv','whose-line-is-it-anyway',
        'saturdaymorningcartoonschannel','classic-nickelodeon','best-of-nick-toons','looneytuneschannel',
        'tom-and-jerry','hanna-barbera','cartoonnetworkchannel','fox-kids-channel',
        'disney-channel-classic','beavisandbutt-head','jackass-tv','the-3-stooges']);
    function loadSurfSkip(){
        try{
            var raw=window.localStorage.getItem(SURF_SKIP_KEY);
            if(surfSkipSaved||raw==='on'||raw==='off')surfSkipCommercials=raw==='on';
        }catch(_){}
    }
    function setSurfSkip(){
        surfSkipCommercials=!surfSkipCommercials;
        surfSkipSaved=writeShared(SURF_SKIP_KEY,surfSkipCommercials?'on':'off');tick();
    }
    function surfDurationTitle(title){
        var t=cleanDirectoryTitle(title);
        if(!t||t.length>512)return null;
        return t.normalize('NFKC').replace(/\s+/g,' ').trim().toLowerCase();
    }
    function surfDurationKey(room,title){return room+'\n'+title;}
    function readSurfDuration(now){
        var raw;
        try{raw=window.localStorage.getItem(SURF_DURATION_KEY);}catch(_){return;}
        if(raw===surfDurationRaw)return;
        surfDurationRaw=raw;
        var next=new Map();
        try{
            if(raw===null){surfDurationRecords=next;return;}
            if(typeof raw!=='string'||raw.length>300000)throw Error('Invalid duration history');
            var packet=JSON.parse(raw);
            if(!packet||packet.version!==1||!Array.isArray(packet.entries)||packet.entries.length>SURF_DURATION_LIMIT)throw Error('Invalid duration history');
            packet.entries.forEach(function(e){
                if(!Array.isArray(e)||e.length!==5||!catalogCache.has(e[0])||
                   e[0]==='nothing-but-commercials'||typeof e[1]!=='string'||surfDurationTitle(e[1])!==e[1]||
                   typeof e[2]!=='number'||!Number.isFinite(e[2])||e[2]<=0||e[2]>604800||
                   !['short','long','manual-ad','manual-program','ambiguous'].includes(e[3])||
                   (e[3]==='short'&&e[2]>=SURF_AD_SECONDS)||(e[3]==='long'&&e[2]<SURF_AD_SECONDS)||
                   !Number.isSafeInteger(e[4])||e[4]>now||e[4]<0)throw Error('Invalid duration entry');
                var key=surfDurationKey(e[0],e[1]);
                if(next.has(key))throw Error('Duplicate duration entry');
                if(now-e[4]<SURF_DURATION_TTL)next.set(key,e);
            });
            surfDurationRecords=next;
        }catch(_){surfDurationRecords=new Map();}
    }
    function rememberSurfDuration(s,now){
        if(!surfSkipCommercials)return;
        readSurfDuration(now);
        var room=string(window.CHANNEL&&window.CHANNEL.name).toLowerCase(),pathRoom=roomFromHref(window.location.pathname);
        var m=s&&s.current;
        if(!catalogCache.has(room)||room==='nothing-but-commercials'||!pathRoom||pathRoom.toLowerCase()!==room||
           !s||s.transition||!s.row||!m||!m.id||!m.type||
           typeof m.length!=='number'||!Number.isFinite(m.length)||m.length<=0||m.length>604800)return;
        var title=surfDurationTitle(m.title);if(!title)return;
        var kind=m.length<SURF_AD_SECONDS?'short':'long';
        // Honor explicit, existing shuffle classifications in this browser.
        try{
            var channel=string(window.CHANNEL&&window.CHANNEL.name);
            var raw=readShared('dbnBroadcastShuffleOverridesV1:'+channel);
            var saved=raw?JSON.parse(raw):null,id=m.type+':'+m.id;
            if(saved&&Object.prototype.hasOwnProperty.call(saved,id)){
                if(saved[id]==='program')kind='manual-program';
                else if(saved[id]==='commercial')kind='manual-ad';
            }
        }catch(_){}
        var key=surfDurationKey(room,title),old=surfDurationRecords.get(key);
        if(old&&now-old[4]<SURF_DURATION_TTL){
            if(old[3]!==kind)kind='ambiguous';
            // Same title with contradictory length/classification is not
            // dependable. Avoid repeat writes while a clip keeps playing.
            if(old[3]===kind&&now-old[4]<86400000)return;
        }
        surfDurationRecords.set(key,[room,title,m.length,kind,now]);
        var entries=Array.from(surfDurationRecords.values()).filter(function(e){return now-e[4]<SURF_DURATION_TTL;})
            .sort(function(a,b){return b[4]-a[4];}).slice(0,SURF_DURATION_LIMIT);
        surfDurationRecords=new Map(entries.map(function(e){return [surfDurationKey(e[0],e[1]),e];}));
        var packet=JSON.stringify({version:1,entries:entries});
        if(writeShared(SURF_DURATION_KEY,packet))surfDurationRaw=packet;
    }
    function surfProtectedShort(room,title){
        return surfShortFormatRooms.has(room)||
            /\b(?:s\d{1,2}\s*e\d{1,3}|season\s*\d+|episode\s*\d+|ep\.?\s*\d+|music\s+videos?|official\s+(?:music\s+)?videos?|songs?|sketch(?:es)?|cartoons?|shorts?|short\s+films?|live\s+performances?|live\s+concerts?|trailers?)\b/i.test(title);
    }
    function surfNonAdLabel(title){
        return /\b(?:commercial[\s\u2010-\u2015-]+free|(?:no|without|with)\s+(?:(?:original|vintage|retro|the)\s+)?(?:commercials?|advertisements?|ad\s+breaks?|tv\s+ads?))\b/i.test(title);
    }
    function surfCommercialReason(room,title,now){
        if(room==='nothing-but-commercials'||!title)return null;
        var keyTitle=surfDurationTitle(title);
        // Long titles are still eligible for explicit title detection.
        var e=keyTitle?surfDurationRecords.get(surfDurationKey(room,keyTitle)):null;
        if(e&&(now-e[4]>=SURF_DURATION_TTL||e[4]>now))e=null;
        if(e&&e[3]==='manual-program')return null;
        if(e&&e[3]==='manual-ad')return 'saved commercial classification';
        if(surfNonAdLabel(title))return null;
        if(isHistoryCommercial(room,title))return 'commercial title';
        if(e&&e[3]==='short'&&e[2]<SURF_AD_SECONDS&&!surfProtectedShort(room,title))
            return 'known runtime under five minutes';
        return null;
    }
    function surfCommercialFilter(eligible,currentKey,matched,titlesFresh,now){
        var result={enabled:surfSkipCommercials,saved:surfSkipSaved,titlesFresh:titlesFresh,skipped:0,
            titleSkipped:0,runtimeSkipped:0,manualSkipped:0,knownDurations:0,labeledAdsWithKnownRuntime:0,labeledAdsUnderFive:0,skippedRooms:[]};
        if(!surfSkipCommercials)return result;
        readSurfDuration(now);
        var known=Array.from(surfDurationRecords.values()).filter(function(e){return now-e[4]<SURF_DURATION_TTL&&e[4]<=now;});
        result.knownDurations=known.length;
        // A small diagnostic, not a claim about every ad on DBN.
        known.forEach(function(e){
            if(e[3]==='ambiguous'||e[3]==='manual-program')return;
            if(e[3]==='manual-ad'||(!surfNonAdLabel(e[1])&&isHistoryCommercial(e[0],e[1]))){
                result.labeledAdsWithKnownRuntime++;
                if(e[2]<SURF_AD_SECONDS)result.labeledAdsUnderFive++;
            }
        });
        if(!titlesFresh)return result;
        // Filter only current, fresh title reports; retain unknown, inactive
        // and stale rooms under the original browsing mode.
        networkCache.rooms.forEach(function(row){
            var room=row.room.toLowerCase();
            if(room===currentKey||!eligible.has(room)||!matched.has(room))return;
            var title=cleanDirectoryTitle(row.nowPlaying);
            var reason=surfCommercialReason(room,title,now);
            if(!reason)return;
            eligible.delete(room);result.skipped++;
            if(reason==='commercial title')result.titleSkipped++;
            else if(reason==='known runtime under five minutes')result.runtimeSkipped++;
            else result.manualSkipped++;
            result.skippedRooms.push({room:catalogCache.get(room).room,reason:reason});
        });
        return result;
    }
    function channelSurfPlan(now,network){
        var currentKey=string((window.CHANNEL&&window.CHANNEL.name)||roomFromHref(window.location.pathname)).toLowerCase();
        var order=DBN_ROOMS.map(function(room){return room.toLowerCase();});
        var index=order.indexOf(currentKey),current=index>=0?catalogCache.get(currentKey):null;
        var fresh=network?network.available&&!network.stale&&!networkError:
            validCache(networkCache,now)&&now-networkCache.at<SPOT_MAX_AGE&&!networkError;
        var matched=fresh?matchDbn(networkCache,catalogCache):new Map();
        var detailsFresh=!!(fresh&&matched.size>0);
        var confirmed=!!(detailsFresh&&recentHistory(networkCache)&&networkCache.previous.active.length>0);
        var titlesFresh=!!(detailsFresh&&Number.isSafeInteger(networkCache.titlesAt)&&networkCache.titlesAt>=0&&networkCache.titlesAt<=networkCache.at&&networkCache.at-networkCache.titlesAt<=FRESH_MS&&now-networkCache.titlesAt<SPOT_MAX_AGE);
        var activeKeys=new Set();
        if(surfMode==='active'&&fresh)matched.forEach(function(r,key){if(r.count>0)activeKeys.add(key);});
        var favoriteData=surfMode==='favorites'?readSurfFavoriteRoster():null;
        var eligible=surfMode==='all'?new Set(order):surfMode==='favorites'?new Set(favoriteData.keys):new Set(activeKeys);
        var skip=surfCommercialFilter(eligible,currentKey,matched,titlesFresh,now);
        function adjacent(dir){
            if(!eligible.size)return null;
            // Outside the roster, Next starts at the first qualifying channel
            // and Previous starts at the last. A roster member never links to itself.
            if(index<0){
                for(var j=0;j<order.length;j++){
                    var jKey=order[dir>0?j:order.length-1-j];
                    if(eligible.has(jKey))return catalogCache.get(jKey);
                }
                return null;
            }
            for(var n=1;n<order.length;n++){
                var key=order[(index+dir*n+order.length)%order.length];
                if(eligible.has(key))return catalogCache.get(key);
            }
            return null;
        }
        var previous=adjacent(-1),next=adjacent(1);
        var favoriteNote=favoriteData?surfFavoriteNote(favoriteData,previous,next):null;
        var ready=surfMode==='all'||(surfMode==='active'?fresh:favoriteData.keys.size>0||!['invalid','unavailable'].includes(favoriteData.state));
        return {mode:surfMode,current:current?current.room:null,currentName:current?current.name:string((window.CHANNEL&&window.CHANNEL.name)||roomFromHref(window.location.pathname)||'Current channel'),number:index>=0?index+1:null,size:order.length,activeCount:surfMode==='active'&&fresh?activeKeys.size:null,ready:ready,favoriteCount:favoriteData?favoriteData.keys.size:null,favoriteState:favoriteData?favoriteData.state:null,favoriteNote:favoriteNote,previous:previous,next:next,skip:skip,previewContext:{matched:matched,detailsFresh:detailsFresh,confirmed:confirmed,titlesFresh:titlesFresh},
            previousInfo:surfDestinationInfo(previous,matched,detailsFresh,confirmed,titlesFresh),nextInfo:surfDestinationInfo(next,matched,detailsFresh,confirmed,titlesFresh)};
    }
    function goSurfChannel(direction){
        // Recheck data age at the moment of the click, not just at the last render.
        var plan=channelSurfPlan(Date.now()),target=direction<0?plan.previous:plan.next;
        if(!plan.ready||!target){tick();return;}
        if(surfSkipCommercials&&surfShownTargets&&surfShownTargets[direction<0?'previous':'next']!==target.room){tick();return;}
        window.location.assign('/r/'+encodeURIComponent(target.room));
    }
    // V273: deliberately entered channel number, resolved only through the
    // fixed DBN roster. No extra directory reads, joins or automatic tuning.
    var directTuneOpen=false;
    function directTuneTarget(raw,current){
        var text=string(raw).trim(),number=/^[0-9]{1,3}$/.test(text)?Number(text):null;
        var target=number!==null&&number>=1&&number<=DBN_ROOMS.length?catalogCache.get(DBN_ROOMS[number-1].toLowerCase()):null;
        var same=!!(target&&current&&target.room.toLowerCase()===current.toLowerCase());
        return {number:target?number:null,target:target||null,same:same,
            message:!text?'Enter a channel number from 1–'+DBN_ROOMS.length+'.':!target?'Enter a whole channel number from 1–'+DBN_ROOMS.length+'.':same?'You’re already on this channel.':'',
            invalid:!!text&&!target};
    }
    function makeDirectTuner(parent,trigger){
        var panel=el('section','dbn273-tuner','',parent);panel.id='dbn273-direct-tuner';panel.hidden=true;
        panel.setAttribute('aria-label','Direct channel tuning');panel.setAttribute('role','region');
        trigger.setAttribute('type','button');trigger.setAttribute('aria-controls',panel.id);trigger.setAttribute('aria-expanded','false');
        trigger.setAttribute('title','Click to tune directly to any DBN channel');
        trigger.onclick=function(){if(directTuneOpen)closeDirectTuner(true);else openDirectTuner();};
        var head=el('div','dbn273-tuner-head','',panel);
        el('span','dbn270-surf-label','Direct Channel Tuning',head);
        var close=el('button','dbn273-tuner-close','Close ×',head);
        close.setAttribute('type','button');close.setAttribute('aria-label','Close direct channel tuning');
        close.onclick=function(){closeDirectTuner(true);};
        var body=el('div','dbn273-tuner-body','',panel);
        var entry=el('div','dbn273-tuner-entry','',body);
        var label=el('label','dbn273-tuner-label','Channel (1–'+DBN_ROOMS.length+')',entry);
        var input=el('input','dbn273-tuner-input','',entry);input.id='dbn273-tuner-number';input.value='';
        label.setAttribute('for',input.id);input.setAttribute('type','text');input.setAttribute('inputmode','numeric');
        input.setAttribute('autocomplete','off');input.setAttribute('spellcheck','false');input.setAttribute('placeholder','001');input.setAttribute('aria-describedby','dbn273-tuner-status');
        input.oninput=function(){if(directTuneOpen)tick();};
        var preview=el('div','dbn273-tuner-preview','',body);
        var name=el('strong','dbn273-tuner-name','Choose a channel',preview);
        var count=el('span','dbn273-tuner-count','—',preview);
        var title=el('span','dbn273-tuner-title','—',preview);
        var tune=el('button','dbn273-tune-button','Tune In',body);tune.setAttribute('type','button');tune.disabled=true;
        tune.onclick=goDirectTune;
        var status=el('div','dbn273-tuner-status','',panel);status.id='dbn273-tuner-status';
        status.setAttribute('role','status');status.setAttribute('aria-live','polite');
        // Handle only keystrokes inside this disclosure; not chat or player shortcuts.
        panel.onkeydown=function(e){
            if(e.key==='Escape'){e.preventDefault();if(typeof e.stopPropagation==='function')e.stopPropagation();closeDirectTuner(true);}
            else if(e.key==='Enter'&&e.target===input){e.preventDefault();if(typeof e.stopPropagation==='function')e.stopPropagation();goDirectTune();}
        };
        return {panel:panel,trigger:trigger,input:input,name:name,count:count,title:title,tune:tune,status:status,close:close};
    }
    function openDirectTuner(){
        if(!surfFields||directTuneOpen)return;
        var plan=channelSurfPlan(Date.now()),f=surfFields.tuner;
        f.input.value=plan.number===null?'':String(plan.number);
        directTuneOpen=true;tick();
        if(typeof f.input.focus==='function')f.input.focus();
        if(typeof f.input.select==='function')f.input.select();
    }
    function closeDirectTuner(returnFocus){
        if(!surfFields)return;
        directTuneOpen=false;tick();
        if(returnFocus&&typeof surfFields.tuner.trigger.focus==='function')surfFields.tuner.trigger.focus();
    }
    function goDirectTune(){
        if(!directTuneOpen||!surfFields)return;
        var plan=channelSurfPlan(Date.now()),candidate=directTuneTarget(surfFields.tuner.input.value,plan.current);
        if(!candidate.target||candidate.same){tick();if(typeof surfFields.tuner.input.focus==='function')surfFields.tuner.input.focus();return;}
        window.location.assign('/r/'+encodeURIComponent(candidate.target.room));
    }
    function renderDirectTuner(plan){
        var f=surfFields.tuner;
        setHidden(f.panel,!directTuneOpen);setAttr(f.trigger,'aria-expanded',String(directTuneOpen));
        if(!directTuneOpen)return {open:false};
        var candidate=directTuneTarget(f.input.value,plan.current),target=candidate.target,ctx=plan.previewContext;
        var info=target?surfDestinationInfo(target,ctx.matched,ctx.detailsFresh,ctx.confirmed,ctx.titlesFresh):null;
        var eligible=!!target&&!candidate.same;
        if(f.tune.disabled!==!eligible)f.tune.disabled=!eligible;
        setAttr(f.input,'aria-invalid',String(candidate.invalid));
        set(f.name,target?target.name+' · Channel '+candidate.number:'Choose a channel');
        set(f.count,target?surfCountLabel(info):'—');setAttr(f.count,'data-state',info?info.countState:'pending');
        var title=target?surfProgramLabel(info):'—';
        set(f.title,title);setAttr(f.title,'title',target?title:'');setAttr(f.title,'data-state',info?info.titleState:'waiting');
        set(f.status,candidate.message);setAttr(f.status,'data-invalid',String(candidate.invalid));
        setAttr(f.tune,'aria-label',target?'Tune in to '+target.name+' on channel '+candidate.number:'Tune in to selected channel');
        return {open:true,number:candidate.number,room:target?target.room:null,canTune:eligible,info:info};
    }
    // V274: recall the previous distinct DBN room from the existing recent
    // visits list. Reuse its actual-navigation semantics and clear control;
    // never add another history store or record a merely previewed room.
    var SURF_RECENT_KEY='dbnNetworkRecentChannelsV1',surfRecallShown=null;
    function lastChannelRecall(current){
        var unavailable={target:null,state:'unavailable'};
        try{
            var raw=window.localStorage.getItem(SURF_RECENT_KEY);
            if(raw===null)return {target:null,state:'empty'};
            if(typeof raw!=='string'||raw.length>4096)return unavailable;
            var data=JSON.parse(raw);
            if(!data||data.version!==1||!Array.isArray(data.rooms)||data.rooms.length>5)return unavailable;
            var here=string(current).toLowerCase(),target=null;
            // Validate the entire packet before making a link, even when its
            // first eligible entry looks valid. Only canonical DBN rooms link.
            for(var i=0;i<data.rooms.length;i++){
                var room=data.rooms[i];
                if(typeof room!=='string'||!/^[a-z0-9_-]{1,128}$/i.test(room))return unavailable;
                var key=room.toLowerCase();
                if(!target&&key!==here&&catalogCache.has(key)){
                    var candidate=catalogCache.get(key);
                    if(DBN_ROOMS.some(function(r){return r.toLowerCase()===key;}))target=candidate;
                }
            }
            return {target:target,state:target?'ready':'empty'};
        }catch(_){return unavailable;}
    }
    function renderLastChannel(plan){
        var f=surfFields.recall,result=lastChannelRecall(plan.current),target=result.target;
        surfRecallShown=target?target.room:null;
        if(f.disabled!==!target)f.disabled=!target;
        set(f,target?'↩ Last: '+target.name:'↩ Last Channel');
        var label=target?'Last Channel: return to '+target.name:
            result.state==='unavailable'?'Last Channel unavailable: recent history could not be read':
            'Last Channel: visit another DBN channel first';
        setAttr(f,'aria-label',label);setAttr(f,'title',label);
        return {room:surfRecallShown,name:target?target.name:null,ready:!!target,state:result.state};
    }
    function goLastChannel(){
        if(!surfFields||!surfRecallShown)return;
        var plan=channelSurfPlan(Date.now()),result=lastChannelRecall(plan.current);
        // A different tab or Clear history may have changed the last destination
        // since the button was drawn. Refresh its label instead of sending the
        // viewer to an unexpected room; a second intentional click can tune it.
        if(!result.target||result.target.room!==surfRecallShown){tick();return;}
        window.location.assign('/r/'+encodeURIComponent(result.target.room));
    }
    function makeChannelSurf(){
        var panel=el('nav','dbn270-surf','');panel.id='dbn270-channel-surf';panel.setAttribute('aria-label','DBN channel surfing');
        var top=el('div','dbn270-surf-head','',panel);
        el('span','dbn270-surf-label','DBN CHANNEL SURFING',top);
        var controls=el('div','dbn275-surf-controls','',top);
        var toggle=el('div','dbn270-surf-modes','',controls);toggle.setAttribute('role','group');toggle.setAttribute('aria-label','Channels to browse');
        var all=el('button','dbn270-surf-mode','All '+DBN_ROOMS.length,toggle);
        var active=el('button','dbn270-surf-mode','Active only',toggle);
        var favorites=el('button','dbn270-surf-mode dbn272-surf-favorites','★ Favorites',toggle);
        favorites.setAttribute('title','Browse your existing saved DBN favorites, including inactive rooms');
        all.setAttribute('type','button');active.setAttribute('type','button');favorites.setAttribute('type','button');
        all.onclick=function(){setSurfMode('all');};active.onclick=function(){setSurfMode('active');};favorites.onclick=function(){setSurfMode('favorites');};
        var skipButton=el('button','dbn275-surf-skip','Skip commercials: Off',controls);
        skipButton.setAttribute('type','button');skipButton.onclick=setSurfSkip;
        var lineup=el('div','dbn270-surf-line','',panel);
        function target(dir){
            var button=el('button','dbn270-surf-target '+(dir<0?'dbn270-surf-prev':'dbn270-surf-next'),'',lineup);
            button.setAttribute('type','button');
            var heading=el('span','dbn271-surf-target-head','',button);
            el('span','dbn270-surf-action',dir<0?'◀ Previous':'Next ▶',heading);
            var count=el('span','dbn271-surf-viewers','—',heading);
            var name=el('span','dbn270-surf-target-name','—',button);
            var program=el('span','dbn271-surf-program','—',button);
            button.onclick=function(){goSurfChannel(dir);};
            return {button:button,name:name,count:count,program:program};
        }
        var previous=target(-1);
        var current=el('div','dbn270-surf-current','',lineup);
        var number=el('button','dbn270-surf-number dbn273-tuner-trigger','Tune to channel ▾',current);
        var name=el('strong','dbn270-surf-name','',current);
        var note=el('span','dbn270-surf-note','',current);
        var recall=el('button','dbn274-last-channel','↩ Last Channel',current);
        recall.setAttribute('type','button');recall.disabled=true;recall.onclick=goLastChannel;
        var next=target(1);
        var tuner=makeDirectTuner(panel,number);
        surfFields={panel:panel,all:all,active:active,favorites:favorites,previous:previous,next:next,number:number,name:name,note:note,tuner:tuner,recall:recall,skipButton:skipButton};
    }
    function mountChannelSurf(motd){
        if(!surfFields)makeChannelSurf();
        // Put the slim strip near the entrance to the MOTD only once. Do not
        // touch the video player or continually reorder the search/carousels.
        if(surfFields.panel.parentNode!==motd)motd.insertBefore(surfFields.panel,motd.firstChild);
    }
    function renderChannelSurf(network,now){
        var f=surfFields,plan=channelSurfPlan(now,network);
        setAttr(f.all,'aria-pressed',String(plan.mode==='all'));setAttr(f.active,'aria-pressed',String(plan.mode==='active'));setAttr(f.favorites,'aria-pressed',String(plan.mode==='favorites'));
        set(f.number,(plan.number===null?'Tune to channel':'Channel '+plan.number+' of '+plan.size)+(directTuneOpen?' ▴':' ▾'));
        setAttr(f.number,'aria-label',(directTuneOpen?'Close':'Open')+' direct channel tuning · '+(plan.number===null?'Outside DBN lineup':'Channel '+plan.number+' of '+plan.size));
        set(f.name,plan.currentName);setAttr(f.name,'title',plan.currentName);
        var note=plan.mode==='all'?(plan.number===null?'Browse the DBN lineup':'All channels'):
            plan.mode==='favorites'?plan.favoriteNote:
            !plan.ready?'Waiting for fresh viewer counts':!plan.previous&&!plan.next?'No other active channels':plan.activeCount+' active channels reported';
        var skip=plan.skip;
        set(f.skipButton,'Skip commercials: '+(skip.enabled?'On':'Off'));
        setAttr(f.skipButton,'aria-pressed',String(skip.enabled));
        setAttr(f.skipButton,'title','Skip identified ads and likely ads with known runtimes under 5:00 when surfing. Nothing But Commercials is exempt. Unknown titles and recognizable short programs remain eligible.');
        if(skip.enabled){
            if(!skip.titlesFresh)note+=' · awaiting fresh titles';
            else if(skip.skipped){
                if(!plan.previous&&!plan.next)note='No other qualifying channels';
                note+=' · '+skip.skipped+' skipped';
            }
            else note+=' · no ads detected';
            if(!skip.saved)note+=' · this page only';
        }
        set(f.note,note);
        function display(item,target,info,label){
            var enabled=!!target,countLabel=surfCountLabel(info),programLabel=surfProgramLabel(info);
            if(item.button.disabled!==!enabled)item.button.disabled=!enabled;
            set(item.name,enabled?target.name:'—');
            set(item.count,countLabel);setAttr(item.count,'data-state',info?info.countState:'pending');
            set(item.program,programLabel);setAttr(item.program,'data-state',info?info.titleState:'waiting');
            setAttr(item.program,'title',enabled?programLabel:'');
            setAttr(item.button,'aria-label',enabled?label+' DBN channel: '+target.name+' · '+countLabel+' · '+programLabel:label+' DBN channel unavailable');
            setAttr(item.button,'title',enabled?'Visit '+target.name+' · '+countLabel+' · '+programLabel:plan.mode==='favorites'?plan.favoriteNote:!plan.ready?'Waiting for fresh viewer counts':'No other qualifying channel');
        }
        display(f.previous,plan.previous,plan.previousInfo,'Previous');display(f.next,plan.next,plan.nextInfo,'Next');
        var tuner=renderDirectTuner(plan),recall=renderLastChannel(plan);
        surfShownTargets={previous:plan.previous?plan.previous.room:null,next:plan.next?plan.next.room:null};
        return {mode:plan.mode,current:plan.current,number:plan.number,rosterSize:plan.size,ready:plan.ready,activeCount:plan.activeCount,favoriteCount:plan.favoriteCount,favoriteState:plan.favoriteState,previous:plan.previous?plan.previous.room:null,next:plan.next?plan.next.room:null,previousInfo:plan.previousInfo,nextInfo:plan.nextInfo,preferenceSaved:surfModeSaved,tuner:tuner,lastChannel:recall,skipCommercials:skip,placement:'top of MOTD'};
    }

    function makeDataHealth(parent){
        var button=fields.refresh;
        button.setAttribute('type','button');
        button.setAttribute('aria-expanded','false');
        button.setAttribute('aria-controls',ID+'-data-health');
        button.setAttribute('title','View DBN data health');
        var panel=el('section','dbn268-health-panel','',parent);
        panel.id=ID+'-data-health';panel.hidden=true;panel.setAttribute('aria-label','DBN data health');
        var head=el('div','dbn268-health-heading','',panel);
        el('span','dbn227-label','DBN Data Health',head);
        var summary=el('span','dbn268-health-summary','Waiting for readings',head);
        var grid=el('div','dbn268-health-grid','',panel);
        function source(label,cls){
            var card=el('div','dbn268-health-card '+cls,'',grid);
            el('div','dbn268-health-label',label,card);
            var state=el('div','dbn268-health-state','Awaiting readings',card);
            var reading=el('div','dbn268-health-reading','',card);
            var detail=el('div','dbn268-health-detail','',card);
            return {card:card,state:state,reading:reading,detail:detail};
        }
        var directory=source('CyTube public directory','dbn268-health-directory');
        var shared=source('Cloudflare shared history','dbn268-health-shared');
        var coverage=el('div','dbn268-health-card dbn268-health-coverage','',grid);
        el('div','dbn268-health-label','Shared history coverage',coverage);
        function coverageRow(label){
            var row=el('div','dbn268-coverage-row','',coverage);
            el('span','dbn268-coverage-label',label,row);
            return el('span','dbn268-coverage-value','—',row);
        }
        var hour=coverageRow('Last 60 min'),day=coverageRow('Last 24 hours');
        var coverageNote=el('div','dbn268-health-detail','Coverage ends at the latest shared sample.',coverage);
        var foot=el('div','dbn268-health-foot','Directory checks about every minute · Shared history refresh about every 6 minutes · Pacific time · Status reflects readings available to this browser, not a server uptime test.',panel);
        fields.dataHealth={button:button,panel:panel,summary:summary,directory:directory,shared:shared,hour:hour,day:day,coverageNote:coverageNote,foot:foot};
        button.onclick=function(){dataHealthOpen=!dataHealthOpen;tick();};
        panel.onkeydown=function(e){if(e.key==='Escape'){dataHealthOpen=false;tick();if(typeof button.focus==='function')button.focus();}};
    }
    function healthCoverage(){
        if(dataHealthCoverageSeries===sharedAudience&&dataHealthCoverageCache)return dataHealthCoverageCache;
        var end=sharedLastAt===null?null:Math.floor(sharedLastAt/60000),h=0,d=0;
        if(end!==null)sharedAudience.forEach(function(r){
            var m=Math.floor(r.at/60000);
            if(m>end-1440&&m<=end)d++;
            if(m>end-60&&m<=end)h++;
        });
        var first=sharedAudience.length?Math.floor(sharedAudience[0].at/60000):null;
        dataHealthCoverageSeries=sharedAudience;
        return dataHealthCoverageCache={at:sharedLastAt,hour:h,day:d,hourGaps:end!==null&&first!==null&&h<Math.min(60,end-first+1),dayGaps:end!==null&&first!==null&&d<Math.min(1440,end-first+1)};
    }
    function renderDataHealth(network,now){
        var f=fields.dataHealth,coverage=healthCoverage();
        var dirAt=networkCache&&Number.isSafeInteger(networkCache.at)&&networkCache.at>=0&&networkCache.at<=now+30000?networkCache.at:null;
        var dirFresh=network.available&&!network.stale;
        var dirStatus=networkError?(dirFresh?'warning':dirAt!==null?'stale':'unavailable'):dirFresh?'ready':dirAt!==null?'stale':'pending';
        var sharedFresh=sharedHistoryFresh(now),collecting=sharedError==='Shared history is collecting';
        var sharedStatus=sharedFresh?(sharedError?'warning':'ready'):sharedLastAt!==null?'stale':collecting?'collecting':sharedError?'unavailable':'pending';
        var warning=['warning','stale','unavailable'].includes(dirStatus)||['warning','stale','unavailable'].includes(sharedStatus)||(sharedFresh&&coverage.hourGaps);
        var state=warning?'warning':dirStatus==='ready'&&sharedStatus==='ready'?'ready':'pending';
        var timestamp=dirAt!==null?new Date(dirAt).toLocaleTimeString([],{hour:'numeric',minute:'2-digit',hour12:true}):null;
        var label=state==='warning'?'Data warning':state==='pending'?'Data pending':'Directory';
        set(f.button,label+(timestamp?' • '+timestamp:'')+(dataHealthOpen?' ▴':' ▾'));
        setAttr(f.button,'data-health',state);setAttr(f.button,'aria-expanded',String(dataHealthOpen));
        setAttr(f.button,'aria-label',(dataHealthOpen?'Hide':'View')+' DBN data health · '+(state==='ready'?'recent readings':state==='warning'?'data needs attention':'waiting for readings'));
        setHidden(f.panel,!dataHealthOpen);
        if(dataHealthOpen){
            set(f.summary,state==='ready'?'Recent readings available':state==='warning'?'Some data needs attention':'Waiting for readings');
            setAttr(f.summary,'data-health',state);
            setAttr(f.directory.card,'data-health',dirStatus);
            set(f.directory.state,dirStatus==='ready'?'Recent reading':dirStatus==='warning'?'Latest check failed':dirStatus==='stale'?'Last known reading':dirStatus==='unavailable'?'Directory unavailable':'Awaiting first reading');
            set(f.directory.reading,dirAt!==null?'Last validated: '+recordClock(dirAt):'No validated reading yet');
            set(f.directory.detail,dirStatus==='ready'?network.listed+' DBN rooms reported · '+fmtNum.format(network.total)+' connected':networkError?(dirFresh?'Recent cached counts retained; latest request failed.':'Latest request failed; no fresh counts.'):(dirAt!==null?'Directory reading is older than 75 seconds.':'Waiting for the next directory check.'));
            setAttr(f.shared.card,'data-health',sharedStatus);
            set(f.shared.state,sharedStatus==='ready'?'Recent shared sample':sharedStatus==='warning'?'Latest refresh incomplete':sharedStatus==='stale'?'Shared history stale':sharedStatus==='collecting'?'Collecting history':sharedStatus==='unavailable'?'Shared history unavailable':'Awaiting first sample');
            set(f.shared.reading,sharedLastAt!==null?'Latest sample: '+recordClock(sharedLastAt):'No validated sample yet');
            var received=sharedFetchedAt!==null?'Last accepted snapshot: '+recordClock(sharedFetchedAt):'No nonempty snapshot accepted yet';
            var sharedDetail=sharedStatus==='stale'?'Sample is outside the 8-minute freshness window. ':sharedStatus==='warning'?(collecting?'Latest response contained no samples. ':'Recent data retained; latest refresh failed or was invalid. '):sharedStatus==='unavailable'?'Latest request failed or was invalid. ':'';
            if(sharedStatus==='stale'&&sharedError&&sharedError!=='Shared history is stale')sharedDetail+=collecting?'Latest response was empty. ':'Latest refresh failed or was invalid. ';
            set(f.shared.detail,sharedDetail+received);
            set(f.hour,coverage.at===null?'—':fmtNum.format(coverage.hour)+' / 60 readings');
            set(f.day,coverage.at===null?'—':fmtNum.format(coverage.day)+' / 1,440 readings');
            set(f.coverageNote,coverage.at===null?'Waiting for shared samples.':(sharedFresh?'':'Last known coverage · ')+'Windows end at latest shared sample.'+(coverage.hourGaps||coverage.dayGaps?' Some minute readings are missing.':coverage.hour<60||coverage.day<1440?' Still building history.':''));
        }
        return {open:dataHealthOpen,status:state,directory:{status:dirStatus,lastAt:dirAt,fresh:dirFresh,latestCheckFailed:networkError},shared:{status:sharedStatus,lastAt:sharedLastAt,lastAcceptedAt:sharedFetchedAt,fresh:sharedFresh,latestRefreshIncomplete:!!sharedError},coverage:{at:coverage.at,last60m:coverage.at===null?null:coverage.hour,last24h:coverage.at===null?null:coverage.day,hourGaps:coverage.hourGaps,dayGaps:coverage.dayGaps}};
    }
    function makeRecordBook(parent){
        var box=el('div','dbn263-record-book','',parent),button=el('button','dbn263-record-toggle','',box);
        button.setAttribute('type','button');button.setAttribute('aria-expanded','false');button.setAttribute('aria-controls',ID+'-record-book');
        el('span','dbn227-label','DBN Network Record Book',button);
        var cue=el('span','dbn263-record-cue','View milestones ▾',button);
        var body=el('div','dbn263-record-body','',box);body.id=ID+'-record-book';body.hidden=true;
        var status=el('div','dbn263-record-status','Waiting for shared records',body);
        var grid=el('div','dbn263-record-grid','',body),cards=[];
        ['Highest network audience','Most active channels','Single-channel audience record','Busiest recorded day'].forEach(function(label,i){
            var card=el('div','dbn263-record-card','',grid);
            el('div','dbn263-record-label',label,card);
            var value=el('div','dbn263-record-value','—',card),detail=el(i===2?'a':'div','dbn263-record-detail','',card);
            var date=el('div','dbn263-record-date','Awaiting readings',card);
            cards.push({value:value,detail:detail,date:date});
        });
        makeRecentRecordBreakers(body);
        var note=el('div','dbn263-record-foot','Records observed from retained history onward · Pacific time · busiest day requires ≥90% of a completed day’s minute readings',body);
        fields.recordBook={box:box,button:button,cue:cue,body:body,status:status,cards:cards,note:note};
        button.onclick=function(){setDashboardExpanded('recordBook',!recordBookOpen);};
    }
    function recordClock(at){
        return new Date(at).toLocaleString('en-US',{timeZone:'America/Los_Angeles',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
    }
    function recordDate(d){
        return new Date(d+'T00:00:00Z').toLocaleDateString('en-US',{timeZone:'UTC',weekday:'long',month:'short',day:'numeric',year:'numeric'});
    }
    function renderRecordBook(now){
        var f=fields.recordBook,d=recordBookData;
        setHidden(f.body,!recordBookOpen);setAttr(f.button,'aria-expanded',String(recordBookOpen));set(f.cue,recordBookOpen?'Hide milestones ▴':'View milestones ▾');
        if(!recordBookOpen)return {open:false};
        var recent=renderRecentRecordBreakers(now);
        if(!d){
            set(f.status,recordBookStatus==='unsupported'?'Requires Audience History Worker V1.7.5':recordBookStatus==='unavailable'?'Record Book temporarily unavailable':'Collecting shared records');
            return {open:true,status:recordBookStatus,recentRecordBreakers:recent};
        }
        var b=d.book,c=d.channel,fresh=now-b.at<=SHARED_FRESH_MS&&now>=b.at-30000&&recordBookStatus==='ready';
        set(f.status,'Network readings since '+recordClock(b.since)+' · Updated '+recordClock(b.at)+(fresh?'':' · Last known records'));
        set(f.cards[0].value,fmtNum.format(b.networkPeak[0])+' viewers');set(f.cards[0].detail,'');set(f.cards[0].date,recordClock(b.networkPeak[1]));
        set(f.cards[1].value,fmtNum.format(b.activePeak[0])+' of '+DBN_ROOMS.length);set(f.cards[1].detail,'channels active');set(f.cards[1].date,recordClock(b.activePeak[1]));
        var member=c?catalogCache.get(c.peak[0]):null;
        set(f.cards[2].value,c?fmtNum.format(c.peak[1])+' viewers':'—');
        set(f.cards[2].detail,member?member.name+' ↗':'Awaiting channel observations');
        if(member)setAttr(f.cards[2].detail,'href','/r/'+encodeURIComponent(member.room));
        else if(f.cards[2].detail.getAttribute('href')!==null)f.cards[2].detail.removeAttribute('href');
        set(f.cards[2].date,c?recordClock(c.peak[2]):'');setAttr(f.cards[2].detail,'title',c?'Earliest included channel reading '+recordClock(c.since):'');
        var best=b.bestDay;
        set(f.cards[3].value,best?leaderboardAverage(best[1]/best[2])+' avg viewers':'—');
        set(f.cards[3].detail,best?recordDate(best[0]):'Awaiting a qualifying completed day');
        set(f.cards[3].date,best?fmtNum.format(best[2])+' / '+fmtNum.format(best[3])+' readings · '+Math.floor(best[2]/best[3]*100)+'% coverage':'Minimum 90% coverage');
        return {open:true,status:fresh?'ready':'last-known',recentRecordBreakers:recent,at:b.at,networkPeak:b.networkPeak,activePeak:b.activePeak,channelPeak:c?c.peak:null,bestDay:best};
    }
    function decodeSharedHistory(payload,now) {
        if(!payload||payload.schemaVersion!==1||payload.rosterId!==SHARED_ROSTER_ID||payload.rosterSize!==DBN_ROOMS.length||payload.sampleIntervalMs!==60000||
           !Array.isArray(payload.samples)||payload.samples.length>SHARED_MAX_RECORDS)throw Error('Unexpected shared history schema or roster');
        if(!payload.samples.length){
            if(payload.lastAt!==null)throw Error('Invalid empty shared history');
            return [];
        }
        var prev=null,records=payload.samples.map(function(pair){
            if(!Array.isArray(pair)||pair.length!==2||!Number.isSafeInteger(pair[0])||pair[0]<0||pair[0]>now+30000||
               !Number.isSafeInteger(pair[1])||pair[1]<0||
               (prev!==null&&Math.floor(pair[0]/60000)<=Math.floor(prev/60000)))throw Error('Invalid shared history sample');
            prev=pair[0];return {at:pair[0],total:pair[1]};
        });
        if(payload.lastAt!==prev||prev-records[0].at>25*60*60000+60000)throw Error('Invalid shared history timestamps');
        return records;
    }
    function admitSharedHistory(payload,fetchedAt,now){
        if(!Number.isSafeInteger(fetchedAt)||fetchedAt<0||fetchedAt>now+30000)throw Error('Invalid shared history fetch time');
        var records=decodeSharedHistory(payload,now);
        if(!records.length){
            sharedError='Shared history is collecting';
            return false;
        }
        var last=records[records.length-1].at;
        if(sharedLastAt!==null&&last<sharedLastAt)throw Error('Older shared history response');
        // Avoid replacing a series with a shorter, differently sampled response at the same timestamp.
        if(last===sharedLastAt&&records.length<sharedAudience.length)return false;
        if(last!==sharedLastAt||records.length!==sharedAudience.length||
           records.some(function(record,i){return record.at!==sharedAudience[i].at||record.total!==sharedAudience[i].total;})){
            sharedAudience=records;sharedLastAt=last;
        }
        admitHeatArchive(payload,records);
        admitLeaderboard(payload,last);
        admitWeeklyLeaderboard(payload,last);
        admitRecordBook(payload,last);
        admitIndividualRecords(payload,last);
        // Optional backward-compatible program state. The search module validates
        // it independently; old Worker payloads simply retain local-only search.
        if(typeof window.__DBNSharedProgramChangesV249==='function'){
            try{window.__DBNSharedProgramChangesV249(payload.programChanges||null,last);}catch(_){}
        }
        sharedFetchedAt=Math.max(sharedFetchedAt||0,fetchedAt);
        sharedError=now-last>SHARED_FRESH_MS?'Shared history is stale':null;
        return true;
    }
    function adoptSharedAudience(now){
        var raw=readShared(SHARED_KEY);
        if(!raw||raw===sharedRaw||raw.length>SHARED_MAX_BYTES)return;
        sharedRaw=raw;
        try{
            var saved=JSON.parse(raw);
            if(saved&&(!sharedFetchedAt||saved.fetchedAt>=sharedFetchedAt))admitSharedHistory(saved.payload,saved.fetchedAt,now);
        }catch(_){/* invalid cache never replaces a valid history */}
    }
    function sharedHistoryFresh(now){
        return sharedLastAt!==null&&sharedLastAt<=now+30000&&now-sharedLastAt<=SHARED_FRESH_MS;
    }
    function sharedAudienceBaseline(at,now){
        if(!sharedHistoryFresh(now))return null;
        // Compare the current displayed live directory total with an actual shared observation
        // five to six-and-a-half minutes earlier. Per-room rankings keep their own baseline.
        for(var i=sharedAudience.length-1;i>=0;i--){
            var gap=at-sharedAudience[i].at;
            if(gap>=TREND_MS&&gap<=TREND_MAX_GAP_MS)return sharedAudience[i];
            if(gap>TREND_MAX_GAP_MS)break;
        }
        return null;
    }
    // V255: same Pacific wall-clock time on the preceding calendar day.
    // Match an actual observation within 90 seconds, not an extrapolated value.
    var YESTERDAY_ZONE='America/Los_Angeles',YESTERDAY_TOLERANCE=90000,YESTERDAY_HOUR=3600000;
    var yesterdayFormatter=null,yesterdayTargetCache=null;
    function pacificWallMillis(at){
        try{
            if(!yesterdayFormatter)yesterdayFormatter=new Intl.DateTimeFormat('en-US',{timeZone:YESTERDAY_ZONE,year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric',second:'numeric',hourCycle:'h23'});
            var parts={};
            yesterdayFormatter.formatToParts(new Date(at)).forEach(function(p){if(p.type!=='literal')parts[p.type]=Number(p.value);});
            if(!['year','month','day','hour','minute','second'].every(function(k){return Number.isFinite(parts[k]);}))return null;
            return Date.UTC(parts.year,parts.month-1,parts.day,parts.hour,parts.minute,parts.second)+((at%1000)+1000)%1000;
        }catch(_){return null;}
    }
    function sameTimeYesterdayTarget(at){
        if(yesterdayTargetCache&&yesterdayTargetCache.at===at)return yesterdayTargetCache.target;
        var wall=pacificWallMillis(at),target=null;
        if(wall!==null){
            var desired=wall-DAILY_WINDOW_MS,center=at-DAILY_WINDOW_MS;
            // Pacific offset changes by one hour at DST boundaries. Prefer
            // the occurrence closest to an elapsed 24h if yesterday repeats
            // an hour. If the previous day's wall time did not exist, abstain.
            var candidates=[center,center-YESTERDAY_HOUR,center+YESTERDAY_HOUR];
            for(var i=0;i<candidates.length;i++){
                if(pacificWallMillis(candidates[i])===desired){target={at:candidates[i],wall:desired};break;}
            }
        }
        yesterdayTargetCache={at:at,target:target};
        return target;
    }
    function nearestYesterdayReading(records,target,countKey){
        if(!records.length||!target)return null;
        var lo=0,hi=records.length;
        while(lo<hi){
            var mid=(lo+hi)>>1;
            if(records[mid].at<target.at-YESTERDAY_TOLERANCE)lo=mid+1;else hi=mid;
        }
        var best=null,bestGap=Infinity;
        for(var i=lo;i<records.length&&records[i].at<=target.at+YESTERDAY_TOLERANCE;i++){
            var r=records[i],gap=Math.abs(r.at-target.at);
            var count=r[countKey||'total'];
            if(!Number.isSafeInteger(count)||count<0||!Number.isFinite(r.at)||gap>bestGap)continue;
            var wall=pacificWallMillis(r.at);
            // Do not select a reading across the skipped/repeated clock hour
            // simply because its elapsed UTC time is close.
            if(wall===null||Math.abs(wall-target.wall)>YESTERDAY_TOLERANCE)continue;
            if(gap<bestGap||(gap===bestGap&&(!best||r.at<best.at))){best=r;bestGap=gap;}
        }
        return best;
    }
    function yesterdayAudienceComparison(network,now){
        var empty={available:false,status:'current-unavailable',source:null,timeZone:YESTERDAY_ZONE,targetAt:null,baselineAt:null,
            differenceMs:null,previousTotal:null,currentTotal:null,delta:null,percent:null};
        if(!network.available||network.stale||networkError||!Number.isSafeInteger(network.total)||network.total<0||!Number.isSafeInteger(network.at))return empty;
        empty.currentTotal=network.total;
        var target=sameTimeYesterdayTarget(network.at);
        if(!target){empty.status='clock-time-unavailable';return empty;}
        empty.targetAt=target.at;
        var sharedReady=sharedHistoryFresh(now);
        var record=sharedReady?nearestYesterdayReading(sharedAudience,target):null,source=record?'shared':null;
        if(!record){record=nearestYesterdayReading(dailyAudienceHistory,target);if(record)source='local';}
        if(!record){
            var havePrior=sharedReady&&sharedAudience.length&&sharedAudience[0].at<=target.at+YESTERDAY_TOLERANCE||
                dailyAudienceHistory.length&&dailyAudienceHistory[0].at<=target.at+YESTERDAY_TOLERANCE;
            empty.status=havePrior?'missing-reading':'collecting';return empty;
        }
        var delta=network.total-record.total;
        return {available:true,status:'ready',source:source,timeZone:YESTERDAY_ZONE,targetAt:target.at,baselineAt:record.at,
            differenceMs:record.at-target.at,previousTotal:record.total,currentTotal:network.total,delta:delta,
            percent:record.total>0?delta/record.total*100:null};
    }
    function yesterdayPercent(value){
        if(value===null)return '';
        if(value!==0&&Math.abs(value)<0.05)return ' ('+(value>0?'+':'−')+'<0.1%)';
        return ' ('+(value>0?'+':value<0?'−':'')+Math.abs(value).toLocaleString(undefined,{minimumFractionDigits:1,maximumFractionDigits:1})+'%)';
    }
    function yesterdayTime(at){
        return new Date(at).toLocaleString('en-US',{timeZone:YESTERDAY_ZONE,month:'short',day:'numeric',hour:'numeric',minute:'2-digit',hour12:true,timeZoneName:'short'});
    }
    function renderYesterdayAudience(network,now){
        var value=yesterdayAudienceComparison(network,now),dir='pending',label,tip;
        if(value.available){
            dir=value.delta>0?'up':value.delta<0?'down':'same';
            var unit=Math.abs(value.delta)===1?' viewer':' viewers';
            var change=dir==='up'?'▲ +'+fmtNum.format(value.delta)+unit:dir==='down'?'▼ −'+fmtNum.format(-value.delta)+unit:'— No change';
            label=change+' · vs this time yesterday'+yesterdayPercent(value.percent)+' · '+(value.source==='shared'?'Shared':'Local');
            tip='Current directory: '+fmtNum.format(value.currentTotal)+' connected. Yesterday: '+fmtNum.format(value.previousTotal)+' connected at '+yesterdayTime(value.baselineAt)+'. Target: '+yesterdayTime(value.targetAt)+'. Closest actual '+(value.source==='shared'?'shared network-wide':'local')+' reading within 90 seconds.'+(value.percent===null?' Percentage unavailable because yesterday’s total was zero.':' Percentage uses yesterday’s total.');
        }else if(value.status==='collecting'){
            label='Yesterday comparison · collecting history';tip='Waiting for a confirmed reading at the same Pacific clock time on the preceding day.';
        }else if(value.status==='clock-time-unavailable'){
            label='Yesterday comparison · clock time unavailable';tip='The matching Pacific clock time did not exist or could not be resolved (for example, a daylight-saving time change).';
        }else if(value.status==='missing-reading'){
            label='Yesterday comparison · no nearby reading';tip='No recorded audience observation within 90 seconds of '+yesterdayTime(value.targetAt)+'. No value was estimated.';
        }else{
            label='Yesterday comparison · live counts unavailable';tip='Requires a fresh current public directory reading.';
        }
        set(fields.yesterday,label);setAttr(fields.yesterday,'data-direction',dir);setAttr(fields.yesterday,'title',tip);
        return value;
    }

    async function refreshSharedHistory(){
        var now=Date.now();adoptSharedAudience(now);
        if(document.hidden||sharedBusy||now<sharedRetryAt||
           (sharedFetchedAt!==null&&now-sharedFetchedAt<SHARED_POLL_MS))return;
        if(!['cytu.be','www.cytu.be'].includes(window.location.hostname)||typeof window.fetch!=='function')return;
        // Visible clients only, one request per origin/browser about every six minutes.
        // The collector itself still runs once per minute independently.
        var lease=Number(readShared(SHARED_LEASE_KEY)||0);
        if(Number.isFinite(lease)&&lease>now&&lease<now+SHARED_POLL_MS+SHARED_JITTER_MS+60000)return;
        var next=now+SHARED_POLL_MS+Math.floor(Math.random()*SHARED_JITTER_MS);
        var claimed=String(next);writeShared(SHARED_LEASE_KEY,claimed);
        sharedBusy=true;sharedRetryAt=next;
        var controller=typeof AbortController==='function'?new AbortController():null;
        var timeout=controller?window.setTimeout(function(){controller.abort();},12000):null;
        try{
            var resp=await window.fetch(SHARED_URL,{method:'GET',mode:'cors',credentials:'omit',cache:'default',redirect:'error',signal:controller?controller.signal:undefined});
            if(!resp.ok)throw Error('Shared history HTTP '+resp.status);
            if(resp.headers&&Number(resp.headers.get('Content-Length'))>SHARED_MAX_BYTES)throw Error('Shared history response too large');
            var raw=await resp.text();
            if(raw.length>SHARED_MAX_BYTES)throw Error('Shared history response too large');
            var payload=JSON.parse(raw),at=Date.now();
            adoptSharedAudience(at);
            if(admitSharedHistory(payload,at,at)){
                var encoded=JSON.stringify({fetchedAt:at,payload:payload});
                // Keep the raw aggregate payload separate from all pre-V229 local history keys.
                if(encoded.length<=SHARED_MAX_BYTES&&writeShared(SHARED_KEY,encoded))sharedRaw=encoded;
            }
        }catch(error){
            sharedError=String(error&&error.message||error);
            // Keep any still-fresh previously validated snapshot. When it expires, the
            // display automatically falls back to independently observed local history.
        }finally{
            if(timeout!==null)window.clearTimeout(timeout);
            sharedBusy=false;
        }
        tick();
    }

    // Exact room identifiers verified against both December 10 MOTD files and the 97-channel tag editor.
    // Membership must not depend on the current page, the carousel viewport, or relative MOTD URLs.
    // Network owner confirmed every room in this roster has "List channel publicly" enabled (Dec 17, 2026).
    // The public directory is a snapshot, not a live socket count. Only spotlight members with no reported viewers across two recent checks.
    // If any DBN room becomes deliberately unlisted, remove it from this public roster before using the spotlight.
    var DBN_ROOMS = [
    "Non-Stop-Action",
    "24-7-Comedy",
    "Gore-and-More",
    "Ed-Wood",
    "So-Bad-They-Are-Good",
    "TheAsylumMovies",
    "The-Breenverse",
    "Joe-Bob-Briggs",
    "hammer-horror",
    "SlasherTV",
    "Kaiju-Central",
    "troma-entertainment",
    "Sanford-and-Son",
    "reno-911",
    "The-Sopranos",
    "Workaholics",
    "Sketch-Comedy",
    "Back-When-Mtv-Was-Cool",
    "The-Whitest-Kids-U-Know",
    "ColumboTV",
    "30-Rock",
    "Classic-Trailer-Park-Boys",
    "Classic-Nickelodeon",
    "SaturdayMorningCartoonsChannel",
    "Classic-TV",
    "classic-tv-2",
    "Classic-TV-3",
    "Best-of-SNL",
    "Tales-From-The-Crypt",
    "The-Muppets",
    "Nothing-But-Commercials",
    "Its-Always-Sunny",
    "Trailer-Park-Boys-Channel",
    "Malcolm-in-the-Middle",
    "The-Office",
    "Married-with-Children",
    "Twilight-Zone",
    "arrested-development",
    "Fox-Kids-Channel",
    "i-love-lucy",
    "breaking-bad",
    "Better-Call-Saul",
    "gilligans-island",
    "whose-line-is-it-anyway",
    "kids-in-the-hall",
    "Sliders",
    "Disney-Channel-Classic",
    "TheX-Files",
    "Twin-Peaks-Show",
    "Eastbound-and-Down",
    "Star-Trek-TNG",
    "Doctor-Who-Classic",
    "spike-tv-man-cave",
    "madTV",
    "True-Detective",
    "Joe-Pera-Talks-With-You",
    "Family-Guy-Show",
    "AnimeForAdults",
    "South-Park-Show",
    "crayon-shin-chan",
    "Best-of-Nick-Toons",
    "LooneyTunesChannel",
    "spongebob-squarepants",
    "BeavisandButt-Head",
    "ren-and-stimpy",
    "futurama-show",
    "king-of-the-hill",
    "Bobs-Burgers",
    "Treehouse-Of-Horror",
    "Classic-Simpsons",
    "The-Simpsons",
    "Animation-For-Adults",
    "Classic-Spongebob",
    "CartoonNetworkChannel",
    "Hanna-Barbera",
    "Regular-Show",
    "the-cleveland-show",
    "Hey-Arnold",
    "Home-Movies",
    "ed-edd-n-eddy",
    "RickandMortyTV",
    "Best-of-Adult-Swim",
    "Attack-on-Titan-Channel",
    "phineas-and-ferb",
    "Dragon-Ball-Z",
    "American-Dad",
    "Uncensored-Family-Guy",
    "Tom-and-Jerry",
    "Archer-Show",
    "Aqua-Teen-Hunger-Force-Show",
    "Dr-Katz-Professional-Therapist",
    "Metal-Maniacs",
    "Jackass-TV",
    "The-3-Stooges",
    "Spider-Man-Channel",
    "Cinco-Cinema-Experience",
    "Anthology-Horror"
];
    var catalogCache=new Map(DBN_ROOMS.map(function(room){
        return [room.toLowerCase(),{room:room,name:room.replace(/[-_]+/g,' ')}];
    }));
    var fmtNum = new Intl.NumberFormat();
    var spotlightAt=null,spotlightRoom=null,spotlightPicks=[],spotlightRotatedAt=null;
    var gemsAt=null,gemsRoom=null,gemPicks=[],gemsRotatedAt=null;
    var css = `
/* V270: static navigation at the top of the MOTD, outside the player. */
#dbn270-channel-surf{box-sizing:border-box;width:calc(100% - 48px);max-width:calc(100% - 48px);margin:0 24px 12px;padding:8px 12px;border:1px solid #894148;border-radius:7px;background:linear-gradient(110deg,#231115,#151112);color:#ffdedf;font:12px/1.35 Arial,sans-serif;text-align:left;}
#dbn270-channel-surf *,#dbn270-channel-surf *:before,#dbn270-channel-surf *:after{box-sizing:border-box;}
#dbn270-channel-surf .dbn270-surf-head{display:flex;align-items:center;justify-content:space-between;gap:5px 10px;flex-wrap:wrap;margin-bottom:6px;}
#dbn270-channel-surf .dbn270-surf-label{font-size:11px;font-weight:800;letter-spacing:.75px;color:#efa4a9;}
#dbn270-channel-surf .dbn275-surf-controls{display:flex;align-items:center;gap:6px;flex-wrap:wrap;max-width:100%;}
#dbn270-channel-surf .dbn275-surf-skip{max-width:100%;border:1px solid #86545b!important;border-radius:4px!important;padding:5px 9px!important;background:#21171a!important;color:#e7c3c5!important;font:700 11px/16px Arial,sans-serif!important;cursor:pointer;}
#dbn270-channel-surf .dbn275-surf-skip[aria-pressed="true"]{background:#194436!important;color:#d0f6db!important;border-color:#6cb394!important;}
#dbn270-channel-surf .dbn270-surf-modes{display:flex;flex-wrap:wrap;max-width:100%;gap:3px;background:#100e10;border:1px solid #5f3439;padding:2px;border-radius:4px;}
#dbn270-channel-surf .dbn270-surf-mode{font:700 11px/16px Arial,sans-serif!important;background:transparent!important;color:#dcb6b9!important;border:0!important;border-radius:3px!important;padding:3px 10px!important;white-space:nowrap;cursor:pointer;}
#dbn270-channel-surf .dbn270-surf-mode[aria-pressed="true"]{background:#62282f!important;color:#fff0f1!important;}
#dbn270-channel-surf .dbn272-surf-favorites{color:#f4d18d!important;}
#dbn270-channel-surf .dbn272-surf-favorites[aria-pressed="true"]{background:#664822!important;color:#ffe9b4!important;box-shadow:inset 0 0 0 1px #b78c49!important;}
@media(max-width:360px){#dbn270-channel-surf .dbn270-surf-mode{padding:3px 7px!important;}}

#dbn270-channel-surf .dbn270-surf-line{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr) minmax(0,1.35fr);gap:8px;align-items:stretch;}
#dbn270-channel-surf .dbn270-surf-target{min-width:0;display:flex;flex-direction:column;justify-content:flex-start;gap:3px;padding:7px 9px!important;border:1px solid #79404a!important;border-radius:5px!important;background:#34191e!important;color:#ffdbde!important;cursor:pointer;box-shadow:none!important;text-shadow:none!important;}
#dbn270-channel-surf .dbn270-surf-target:disabled{opacity:.45;cursor:default;}
#dbn270-channel-surf .dbn270-surf-action{font-size:11px;font-weight:700;white-space:nowrap;color:#ffb9bd;}
#dbn270-channel-surf .dbn271-surf-target-head{display:flex;align-items:center;justify-content:space-between;gap:4px;width:100%;min-width:0;}
#dbn270-channel-surf .dbn270-surf-next .dbn271-surf-target-head{flex-direction:row-reverse;}
#dbn270-channel-surf .dbn271-surf-viewers{max-width:100%;min-width:0;overflow:hidden;text-overflow:ellipsis;font-size:11px;line-height:15px;font-weight:800;white-space:nowrap;color:#d3a7aa;}
#dbn270-channel-surf .dbn271-surf-viewers[data-state="active"]{color:#a9e3ba;}
#dbn270-channel-surf .dbn271-surf-viewers[data-state="zero"]{color:#e5b88c;}
#dbn270-channel-surf .dbn271-surf-program{width:100%;min-width:0;height:2.7em;line-height:1.35;font-size:11px;color:#e8cacc;white-space:normal;overflow:hidden;overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;}
#dbn270-channel-surf .dbn271-surf-program[data-state="waiting"],#dbn270-channel-surf .dbn271-surf-program[data-state="unreported"]{color:#bfa1a5;}
#dbn270-channel-surf .dbn270-surf-target-name{display:block;width:100%;font-size:12px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
#dbn270-channel-surf .dbn270-surf-prev{text-align:left;align-items:flex-start;}
#dbn270-channel-surf .dbn270-surf-next{text-align:right;align-items:flex-end;}
#dbn270-channel-surf .dbn270-surf-target:hover:not(:disabled){background:#53252c!important;border-color:#e18c94!important;}
#dbn270-channel-surf button:focus-visible{outline:2px solid #ffbec4!important;outline-offset:2px;}
#dbn270-channel-surf .dbn270-surf-current{min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;text-align:center;}
#dbn270-channel-surf .dbn270-surf-number{font-size:10px;color:#dfacb0;font-weight:700;text-transform:uppercase;white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis;}
#dbn270-channel-surf .dbn273-tuner-trigger{padding:3px 8px!important;background:#2b171c!important;border:1px solid #87505a!important;border-radius:4px!important;color:#f7c5c8!important;font:700 10px/14px Arial,sans-serif!important;cursor:pointer;}
#dbn270-channel-surf .dbn273-tuner-trigger:hover,#dbn270-channel-surf .dbn273-tuner-trigger[aria-expanded="true"]{background:#55292f!important;border-color:#b76a73!important;}
#dbn270-channel-surf .dbn273-tuner{border:1px solid #684044;border-radius:5px;background:#201416;margin-top:8px;padding:10px 12px;}
#dbn270-channel-surf .dbn273-tuner[hidden]{display:none!important;}
#dbn270-channel-surf .dbn273-tuner-head{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;}
#dbn270-channel-surf .dbn273-tuner-close{border:1px solid #73474b!important;border-radius:4px!important;background:#311b20!important;color:#efd2d4!important;font:700 11px/15px Arial,sans-serif!important;padding:3px 8px!important;cursor:pointer;}
#dbn270-channel-surf .dbn273-tuner-body{display:grid;grid-template-columns:minmax(90px,112px) minmax(0,1fr) auto;gap:10px;align-items:center;}
#dbn270-channel-surf .dbn273-tuner-entry,#dbn270-channel-surf .dbn273-tuner-preview{display:flex;min-width:0;flex-direction:column;gap:3px;}
#dbn270-channel-surf .dbn273-tuner-label{font:700 11px/15px Arial,sans-serif;color:#dcb6b9;margin:0;}
#dbn270-channel-surf .dbn273-tuner-input{box-sizing:border-box;width:100%!important;height:40px!important;min-width:0;background:#100d10!important;border:1px solid #8c515b!important;border-radius:5px!important;color:#fff1f2!important;font:700 22px/28px Arial,sans-serif!important;text-align:center;font-variant-numeric:tabular-nums;margin:0!important;padding:4px 6px!important;}
#dbn270-channel-surf .dbn273-tuner-input:focus-visible{outline:2px solid #ffbec4!important;outline-offset:2px;}
#dbn270-channel-surf .dbn273-tuner-input[aria-invalid="true"]{border-color:#ff898f!important;}
#dbn270-channel-surf .dbn273-tuner-name{display:block;color:#fff2f3;font-size:13px;font-weight:800;overflow-wrap:anywhere;}
#dbn270-channel-surf .dbn273-tuner-count{font-size:11px;font-weight:700;color:#d6adb0;}
#dbn270-channel-surf .dbn273-tuner-count[data-state="active"]{color:#a9e3ba;}
#dbn270-channel-surf .dbn273-tuner-count[data-state="zero"]{color:#e5b88c;}
#dbn270-channel-surf .dbn273-tuner-title{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;height:4.05em;line-height:1.35;font-size:11px;color:#e8cacc;overflow:hidden;overflow-wrap:anywhere;white-space:normal;}
#dbn270-channel-surf .dbn273-tune-button{border:1px solid #bd777e!important;border-radius:5px!important;background:#733139!important;color:#fff1f2!important;font:800 13px/18px Arial,sans-serif!important;padding:9px 16px!important;white-space:nowrap;cursor:pointer;}
#dbn270-channel-surf .dbn273-tune-button:hover:not(:disabled){background:#98434a!important;}
#dbn270-channel-surf .dbn273-tune-button:disabled{opacity:.45;cursor:default;}
#dbn270-channel-surf .dbn273-tuner-status{font-size:11px;line-height:15px;min-height:15px;margin-top:5px;color:#d7b1b5;}
#dbn270-channel-surf .dbn273-tuner-status[data-invalid="true"]{color:#ff9ca1;}
@media(max-width:600px){#dbn270-channel-surf .dbn273-tuner-body{grid-template-columns:minmax(0,1fr);}#dbn270-channel-surf .dbn273-tuner-input{max-width:128px;}#dbn270-channel-surf .dbn273-tune-button{width:100%;}}

#dbn270-channel-surf .dbn270-surf-name{display:block;max-width:100%;color:#fff3f3;font-size:14px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
#dbn270-channel-surf .dbn274-last-channel{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:3px 9px!important;margin-top:3px;background:#352229!important;border:1px solid #95646d!important;border-radius:4px!important;color:#ffe2c8!important;font:700 11px/16px Arial,sans-serif!important;cursor:pointer;}
#dbn270-channel-surf .dbn274-last-channel:hover:not(:disabled){background:#60353b!important;border-color:#ebb5ae!important;}
#dbn270-channel-surf .dbn274-last-channel:disabled{opacity:.48;cursor:default;color:#e2bcb8!important;}
#dbn270-channel-surf .dbn270-surf-note{max-width:100%;color:#c9a7ab;font-size:10px;line-height:1.2;text-align:center;}
@media(max-width:600px){#dbn270-channel-surf{width:calc(100% - 24px);max-width:calc(100% - 24px);margin:0 12px 12px;padding:7px 8px;}#dbn270-channel-surf .dbn270-surf-line{grid-template-columns:repeat(2,minmax(0,1fr));gap:5px;}#dbn270-channel-surf .dbn270-surf-current{grid-column:1/-1;grid-row:1;padding-bottom:3px;}#dbn270-channel-surf .dbn270-surf-prev{grid-column:1;grid-row:2;}#dbn270-channel-surf .dbn270-surf-next{grid-column:2;grid-row:2;}#dbn270-channel-surf .dbn270-surf-target{padding:6px 7px!important;}#dbn270-channel-surf .dbn270-surf-target-name{font-size:11px;}#dbn270-channel-surf .dbn270-surf-name{font-size:13px;}#dbn270-channel-surf .dbn270-surf-action,#dbn270-channel-surf .dbn271-surf-viewers{font-size:10px;}#dbn270-channel-surf .dbn271-surf-program{height:4.05em;-webkit-line-clamp:3;}}
@media(max-width:360px){#dbn270-channel-surf .dbn271-surf-target-head{flex-direction:column;align-items:flex-start;gap:0;}#dbn270-channel-surf .dbn270-surf-next .dbn271-surf-target-head{flex-direction:column;align-items:flex-end;}}
/* V232: badges are absolute children, never flex/grid items, and do not change banner dimensions. */
#motd .motd-banners .column a[data-dbn232-badge-host="true"]{position:relative!important;}
#motd .motd-banners .column a[data-dbn232-badge-host="true"]>.dbn232-viewer-badge{
 position:absolute!important;bottom:5px!important;right:5px!important;top:auto!important;left:auto!important;z-index:40!important;
 display:inline-flex!important;align-items:center!important;justify-content:center!important;gap:4px!important;
 box-sizing:border-box!important;width:auto!important;height:auto!important;max-width:calc(100% - 10px)!important;min-width:0!important;
 border:1px solid #49765b!important;border-radius:4px!important;padding:2px 5px!important;
 background:rgba(12,24,17,.94)!important;color:#d4f7df!important;box-shadow:0 1px 4px #0009!important;
 font:800 10px/12px Arial,sans-serif!important;letter-spacing:.1px!important;text-indent:0!important;
 text-decoration:none!important;text-shadow:none!important;white-space:nowrap!important;overflow:hidden!important;
 pointer-events:none!important;user-select:none!important;animation:none!important;transition:none!important;transform:none!important;
}
#motd .motd-banners .column a>.dbn232-viewer-badge:before{
 content:''!important;display:block!important;width:5px!important;height:5px!important;flex:0 0 5px!important;border-radius:50%!important;
 background:#82e6a3!important;box-shadow:none!important;
}
#motd .motd-banners .column a>.dbn232-viewer-badge:after{content:attr(data-count-label)!important;display:block!important;min-width:0!important;overflow:hidden!important;text-overflow:ellipsis!important;}
#motd .motd-banners .column a[data-dbn232-badge-host="true"]>.dbn232-viewer-badge[data-state="inactive"]{
 color:#d3d5d5!important;border-color:#656a6b!important;background:rgba(24,27,28,.92)!important;
}
#motd .motd-banners .column a>.dbn232-viewer-badge[data-state="inactive"]:before{background:#a4a9a9!important;}
#motd .motd-banners .column a>.dbn232-viewer-badge[hidden]{display:none!important;}
/* Existing room-information hover overlay takes priority. No accidental pointer interception. */
#motd .motd-banners a.dbn-viewer-banner-v6:hover>.dbn232-viewer-badge,
#motd .motd-banners a.dbn-viewer-banner-v6:focus-within>.dbn232-viewer-badge{visibility:hidden!important;}
@media(max-width:600px){#motd .motd-banners .column a[data-dbn232-badge-host="true"]>.dbn232-viewer-badge{bottom:4px!important;right:4px!important;padding:2px 4px!important;font-size:9px!important;line-height:11px!important;}}
/* Only hide our retired information bars; leave the native player, MOTD, and banners intact. */
#dbn-live-broadcast-v206,#dbn-broadcast-dashboard-v207,#dbn-broadcast-dashboard-v208,#dbn-network-dashboard-v209,#dbn-network-dashboard-v210,#dbn-network-dashboard-v211,#dbn-network-dashboard-v212,#dbn-network-dashboard-v213,#dbn-network-dashboard-v213-inset,#dbn-network-dashboard-v214,#dbn-network-dashboard-v214-inset,#dbn-network-dashboard-v215,#dbn-network-dashboard-v215-inset,#dbn-network-dashboard-v216,#dbn-network-dashboard-v216-inset,#dbn-network-dashboard-v217,#dbn-network-dashboard-v217-inset,#dbn-network-dashboard-v218,#dbn-network-dashboard-v218-inset,#dbn-network-dashboard-v219,#dbn-network-dashboard-v219-inset,#dbn-network-dashboard-v220,#dbn-network-dashboard-v220-inset,#dbn-network-dashboard-v221,#dbn-network-dashboard-v221-inset,#dbn-network-dashboard-v222,#dbn-network-dashboard-v222-inset,#dbn-network-dashboard-v223,#dbn-network-dashboard-v223-inset,#dbn-network-dashboard-v224,#dbn-network-dashboard-v224-inset,#dbn-network-dashboard-v225,#dbn-network-dashboard-v225-inset,#dbn-network-dashboard-v226,#dbn-network-dashboard-v226-inset{display:none!important;}
#motd > #${INSET}{box-sizing:border-box!important;display:block!important;clear:both;width:100%!important;max-width:100%!important;padding:24px!important;margin:0!important;border:0!important;box-shadow:none!important;background:transparent!important;}
@media(max-width:760px){#motd > #${INSET}{padding:12px!important;}}
#${ID}{box-sizing:border-box;display:block;clear:both;width:100%!important;margin:0!important;padding:0;color:#fff;background:linear-gradient(120deg,#1a1011,#090909 70%);border:1px solid #a51c25;border-radius:7px;box-shadow:0 0 10px #e4132536;overflow:hidden;font-family:Arial,sans-serif;font-size:13px;line-height:1.35;text-align:left;}
#${ID} *{box-sizing:border-box;}
/* Static panel only: never inherit MOTD hover/animation transforms or act as a scrolling anchor. */
#${INSET},#${ID},#${ID} *{animation:none!important;transition:none!important;transform:none!important;}
#${INSET},#${ID}{overflow-anchor:none!important;}
#${ID} .dbn227-head{display:flex;flex-wrap:wrap;gap:5px 12px;align-items:center;justify-content:space-between;padding:7px 11px;border-bottom:1px solid #4a2024;background:#220d10;}
/* V264 — viewer-controlled layout, no motion or automatic reflow between updates. */
/* V265 — current-channel personal audience milestone. */
#${ID} .dbn265-individual-record{margin:7px 0 3px;padding:9px 10px;border:1px solid #725237;border-left:3px solid #e9bd79;border-radius:5px;background:linear-gradient(110deg,#30241a,#201819);min-width:0;}
#${ID} .dbn265-individual-record[data-record="new"]{border-color:#e7be73;box-shadow:inset 0 0 12px #e1a9501a;}
#${ID} .dbn265-individual-head,#${ID} .dbn265-individual-headline,#${ID} .dbn265-individual-current{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:4px 10px;}
#${ID} .dbn265-individual-head .dbn227-label{color:#efc797;letter-spacing:.65px;}
#${ID} .dbn265-new-record{font-size:10px;font-weight:900;color:#241809;background:#f4d289;border:1px solid #ffe5a9;border-radius:3px;padding:3px 6px;line-height:1.2;}
#${ID} .dbn265-individual-peak{font-weight:850;font-size:clamp(18px,2.4vw,23px);line-height:1.3;color:#ffdfa0;margin:4px 0;}
#${ID} .dbn265-individual-date{font-size:10px;color:#d2bb9f;overflow-wrap:anywhere;}
#${ID} .dbn265-individual-current{margin-top:1px;font-size:11px;color:#e0d1bf;}
#${ID} .dbn265-individual-percent{font-weight:800;color:#f5cf8f;}
#${ID} .dbn265-individual-meter{height:9px;margin:6px 0 3px;border-radius:5px;overflow:hidden;background:#4a3628;border:1px solid #765b3e;}
#${ID} .dbn265-individual-fill{height:100%;width:0;background:linear-gradient(90deg,#a8753d,#f2c77d);border-radius:4px;}
#${ID} .dbn265-individual-note{font-size:10px;line-height:1.3;color:#c9b8a8;margin-top:5px;}
#${ID} .dbn265-individual-record[hidden],#${ID} .dbn265-individual-record [hidden]{display:none!important;}
#${ID} .dbn264-head-tools{display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:6px 10px;min-width:0;}
#${ID} .dbn264-customize-toggle{font:800 11px Arial,sans-serif!important;letter-spacing:.2px;color:#ffd5bf!important;background:#3b1c1e!important;border:1px solid #b16d5b!important;border-radius:4px;padding:6px 10px;cursor:pointer;white-space:normal;}
#${ID} .dbn264-customize-toggle:hover,#${ID} .dbn264-customize-toggle[aria-expanded="true"]{background:#65322e!important;border-color:#ffab91!important;color:#fff!important;}
#${ID} .dbn264-customize-panel{padding:12px 14px;border-bottom:1px solid #854c40;background:linear-gradient(115deg,#281918,#1b1415);min-width:0;}
#${ID} .dbn264-customize-head{display:flex;justify-content:space-between;align-items:center;gap:7px;flex-wrap:wrap;}
#${ID} .dbn264-customize-status{font-size:11px;color:#dfc0ac;font-variant-numeric:tabular-nums;}
#${ID} .dbn264-presets{display:flex;flex-wrap:wrap;gap:7px;margin:9px 0 12px;}
#${ID} .dbn264-preset{border:1px solid #76554a!important;background:#201719!important;color:#eed8cb!important;font:700 12px Arial,sans-serif!important;border-radius:4px;padding:7px 12px;cursor:pointer;}
#${ID} .dbn264-preset[aria-pressed="true"]{background:#5e3730!important;border-color:#e9aa89!important;color:#fff4df!important;}
#${ID} .dbn264-preset:hover,#${ID} .dbn264-section-choice:hover{border-color:#e9aa89!important;}
#${ID} .dbn264-customize-label{font-size:11px;font-weight:800;color:#eac1ad;margin-bottom:6px;}
#${ID} .dbn264-customize-list{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;}
#${ID} .dbn264-section-choice{display:flex;align-items:center;justify-content:space-between;gap:6px;text-align:left;min-width:0;min-height:34px;padding:7px 9px;border:1px solid #554043!important;border-radius:4px;background:#171417!important;color:#d7c6c6!important;font:700 12px Arial,sans-serif!important;cursor:pointer;}
#${ID} .dbn264-choice-name{min-width:0;overflow-wrap:anywhere;}
#${ID} .dbn264-choice-state{font-size:10px;white-space:nowrap;color:#c1a5a5;background:#352628;padding:3px 6px;border-radius:3px;}
#${ID} .dbn264-section-choice[aria-pressed="true"]{background:#19251e!important;border-color:#4f7561!important;color:#e0f4e4!important;}
#${ID} .dbn264-section-choice[aria-pressed="true"] .dbn264-choice-state{color:#b0efc8;background:#2c4a37;}
#${ID} .dbn264-customize-foot{margin-top:9px;font-size:11px;line-height:1.45;color:#cbb9b8;}
#${ID} .dbn264-customize-toggle:focus-visible,#${ID} .dbn264-preset:focus-visible,#${ID} .dbn264-section-choice:focus-visible{outline:2px solid #f3c397!important;outline-offset:2px;}
#${ID} .dbn227-grid[data-layout="single"],#${ID} .dbn227-discovery[data-layout="single"]{grid-template-columns:minmax(0,1fr);}
#${ID} .dbn227-grid[data-layout="single"] .dbn227-cell,#${ID} .dbn227-discovery[data-layout="single"] .dbn227-cell{border-left:0!important;border-top:0!important;}
#${ID} [data-dbn264-section][hidden],#${ID} .dbn264-customize-panel[hidden],#${ID} .dbn227-grid>[hidden],#${ID} .dbn227-discovery[hidden],#${ID} .dbn227-discovery>[hidden]{display:none!important;}
@media(max-width:800px){#${ID} .dbn264-customize-list{grid-template-columns:repeat(2,minmax(0,1fr));}}
@media(max-width:480px){#${ID} .dbn264-customize-list{grid-template-columns:minmax(0,1fr);}#${ID} .dbn264-head-tools{justify-content:flex-start;}#${ID} .dbn264-customize-panel{padding:10px;}#${ID} .dbn264-preset{padding:7px 9px;}}
#${ID} .dbn227-live{font-size:11px;font-weight:800;letter-spacing:1px;color:#ff777e;}
#${ID} .dbn227-live:before{content:'';display:inline-block;width:7px;height:7px;margin-right:6px;border-radius:50%;background:#ff3643;box-shadow:0 0 7px #ff202c;vertical-align:1px;}
#${ID}[data-status="waiting"] .dbn227-live:before,#${ID}[data-status="paused"] .dbn227-live:before{background:#e2aa60;box-shadow:none;}
#${ID} .dbn227-refresh{font-size:10px;color:#d4b8b9;font-variant-numeric:tabular-nums;}
#${ID} .dbn268-health-toggle{min-width:158px;max-width:100%;padding:5px 8px;border:1px solid #674045;border-radius:4px;background:#2b171a;color:#ecd0d0;text-align:center;font-size:11px;font-weight:700;cursor:pointer;line-height:1.4;}
#${ID} .dbn268-health-toggle[data-health="ready"]{border-color:#436e58;color:#b1e0c5;background:#172a22;}
#${ID} .dbn268-health-toggle[data-health="warning"]{border-color:#a97945;color:#ffd091;background:#39261b;}
#${ID} .dbn268-health-toggle:hover,#${ID} .dbn268-health-toggle:focus-visible{outline:1px solid #f2c6a5;outline-offset:1px;}
#${ID} .dbn268-health-panel{padding:11px 14px;border-bottom:1px solid #694040;background:linear-gradient(110deg,#231b1b,#171414);}
#${ID} .dbn268-health-panel[hidden]{display:none!important;}
#${ID} .dbn268-health-heading{display:flex;justify-content:space-between;align-items:center;gap:6px 12px;flex-wrap:wrap;margin-bottom:8px;}
#${ID} .dbn268-health-summary{font-size:11px;font-weight:700;color:#d5bfbe;}
#${ID} .dbn268-health-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;}
#${ID} .dbn268-health-card{min-width:0;padding:10px;border:1px solid #563a3c;border-left:3px solid #98696d;border-radius:5px;background:#211919;}
#${ID} .dbn268-health-card[data-health="ready"]{border-left-color:#75b797;}
#${ID} .dbn268-health-card[data-health="warning"],#${ID} .dbn268-health-card[data-health="stale"],#${ID} .dbn268-health-card[data-health="unavailable"]{border-left-color:#e9ad6d;}
#${ID} .dbn268-health-label{font-size:11px;color:#e0b5b7;font-weight:800;text-transform:uppercase;letter-spacing:.4px;line-height:1.3;}
#${ID} .dbn268-health-state{font-size:13px;font-weight:800;color:#e7c6c7;margin:6px 0;}
#${ID} [data-health="ready"]>.dbn268-health-state,#${ID} .dbn268-health-summary[data-health="ready"]{color:#a5debd;}
#${ID} [data-health="warning"]>.dbn268-health-state,#${ID} [data-health="stale"]>.dbn268-health-state,#${ID} [data-health="unavailable"]>.dbn268-health-state,#${ID} .dbn268-health-summary[data-health="warning"]{color:#ffd092;}
#${ID} .dbn268-health-reading,#${ID} .dbn268-health-detail,#${ID} .dbn268-health-foot{font-size:11px;color:#d2b9b9;line-height:1.45;overflow-wrap:anywhere;}
#${ID} .dbn268-health-detail{margin-top:5px;}
#${ID} .dbn268-health-foot{margin-top:8px;}
#${ID} .dbn268-coverage-row{display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap;font-size:12px;color:#d2b9b9;margin-top:6px;}
#${ID} .dbn268-coverage-value{color:#f2dddd;font-weight:800;font-variant-numeric:tabular-nums;}
@media(max-width:800px){#${ID} .dbn268-health-grid{grid-template-columns:1fr;}#${ID} .dbn268-health-toggle{min-width:0;}}

#${ID} .dbn227-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:stretch;}
#${ID} .dbn227-discovery{display:grid;grid-template-columns:minmax(0,1.75fr) minmax(0,1fr);border-top:1px solid #3e2528;}
#${ID} .dbn227-cell{min-width:0;padding:10px 11px;}
#${ID} .dbn227-cell+.dbn227-cell{border-left:1px solid #3e2528;}
#${ID} .dbn227-label{font-size:10px;font-weight:800;letter-spacing:.9px;color:#ffb1b5;text-transform:uppercase;line-height:1.25;}
#${ID} .dbn227-value{font-size:clamp(16px,2vw,20px);font-weight:800;color:#fff;line-height:1.2;margin:6px 0 3px;overflow-wrap:anywhere;font-variant-numeric:tabular-nums;}
#${ID} .dbn227-current-rank-value{color:#fff;font-variant-numeric:tabular-nums;}
#${ID} .dbn227-current-rank-value[data-status="ranked"]{color:#ffcd82;}
#${ID} .dbn227-current-rank-note{min-height:14px;line-height:1.3;font-size:11px;font-weight:700;font-variant-numeric:tabular-nums;color:#c8b9ba;overflow-wrap:anywhere;}
#${ID} .dbn227-current-rank-note[data-direction="up"],#${ID} .dbn227-current-rank-note[data-direction="new"]{color:#8ce2ad;}
#${ID} .dbn227-current-rank-note[data-direction="down"]{color:#ff8b92;}
#${ID} .dbn227-detail{color:#c8b9ba;font-size:10px;overflow-wrap:anywhere;}
/* V256: comparable live and historical ranks inside the existing card. */
#${ID} .dbn256-ranks{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0;margin-top:8px;border:1px solid #443437;border-radius:5px;background:#161314;min-width:0;}
#${ID} .dbn256-rank{min-width:0;padding:8px 10px;}
#${ID} .dbn256-day-rank{border-left:1px solid #443437;background:#17201b;border-radius:0 4px 4px 0;}
#${ID} .dbn256-rank-caption{font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.5px;color:#c9b7b9;line-height:1.25;}
#${ID} .dbn256-day-rank .dbn256-rank-caption{color:#a9d4bb;}
#${ID} .dbn256-rank .dbn227-value{margin:4px 0 3px;line-height:1.2;font-variant-numeric:tabular-nums;}
#${ID} .dbn256-day-rank-value[data-status="ranked"]{color:#9cdeb8;}
#${ID} .dbn256-rank .dbn227-current-rank-note{min-height:29px;}
#${ID} .dbn256-current-share{font-size:11px;font-weight:700;color:#c8b9ba;padding:6px 2px 1px;min-height:18px;line-height:1.3;overflow-wrap:anywhere;}
#${ID} .dbn256-current-share[data-status="ready"]{color:#a9d4bb;}
@media(max-width:480px){#${ID} .dbn256-rank{padding:7px 6px;}#${ID} .dbn256-rank .dbn227-value{font-size:16px;}}
/* V230: fill only the spare height of the existing stretched grid cell. */
#${ID} .dbn227-current-channel{display:flex;flex-direction:column;min-height:0;}
#${ID} .dbn227-current-channel > :not(.dbn227-history){flex:0 0 auto;}
#${ID} .dbn227-history{min-width:0;min-height:0;flex:1 0 auto;display:flex;flex-direction:column;margin-top:8px;padding:8px 9px;border-radius:5px;border:1px solid #4b6256;background:linear-gradient(115deg,#19241e,#121815 68%);}
#${ID} .dbn227-history-head,#${ID} .dbn227-history-stats,#${ID} .dbn227-history-note{flex:0 0 auto;}
#${ID} .dbn227-history-head{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:4px 8px;min-width:0;}
#${ID} .dbn229-history-controls{display:flex;align-items:center;gap:4px;flex-wrap:wrap;justify-content:flex-end;max-width:100%;}
#${ID} .dbn269-export-button{background:#24392d!important;border:1px solid #587a65!important;border-radius:4px!important;padding:4px 6px!important;color:#d1ecdb!important;font:700 10px/14px Arial,sans-serif!important;min-width:66px;white-space:nowrap;cursor:pointer;}
#${ID} .dbn269-export-button:hover:not(:disabled),#${ID} .dbn269-export-button:focus-visible{background:#355e48!important;outline:1px solid #a5dfc0!important;outline-offset:1px;}
#${ID} .dbn269-export-button:disabled{opacity:.5;cursor:default;}
#${ID} .dbn269-export-status{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;}

#${ID} .dbn229-history-source{font-size:9px;line-height:18px;font-weight:700;white-space:nowrap;min-width:35px;text-align:right;color:#b9c9c0;}
#${ID} .dbn229-history-source[data-source="shared"]{color:#a5dfc0;}
#${ID} .dbn229-history-range{display:inline-flex;align-items:center;gap:2px;padding:2px;border:1px solid #4b6256;border-radius:4px;background:#141b17;}
#${ID} .dbn229-history-range button{border:0!important;border-radius:2px!important;background:transparent!important;color:#c3d0c8!important;font:700 10px Arial,sans-serif!important;min-width:29px;padding:3px 5px!important;cursor:pointer;line-height:12px;text-shadow:none!important;box-shadow:none!important;}
#${ID} .dbn229-history-range button[aria-pressed="true"]{background:#355e48!important;color:#e1f5e8!important;}
#${ID} .dbn229-history-range button:focus-visible{outline:2px solid #a5dfc0!important;outline-offset:1px;}
#${ID} .dbn229-history-controls,#${ID} .dbn229-history-range{flex-shrink:0;}
#${ID} .dbn227-history-head .dbn227-label{color:#a5dfc0;font-size:10px;}
#${ID} .dbn227-history-window{font-size:10px;color:#b6c8be;white-space:nowrap;}
#${ID} .dbn227-history-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin:7px 0 4px;}
#${ID} .dbn227-history-stat{min-width:0;display:flex;align-items:baseline;gap:5px;}
#${ID} .dbn227-history-stat-label{font-size:10px;color:#becac1;white-space:nowrap;}
#${ID} .dbn227-history-stat-value{font-size:14px;font-variant-numeric:tabular-nums;font-weight:800;overflow-wrap:anywhere;color:#f0f6f2;}
#${ID} .dbn227-history-stat:first-child .dbn227-history-stat-value{color:#f2cd81;}
#${ID} .dbn227-history-stat:first-child .dbn227-history-stat-label:before{content:'◆';font-size:8px;margin-right:4px;color:#f2cd81;}
#${ID} .dbn227-history-chart{display:grid;flex:1 0 auto;grid-template-columns:minmax(26px,max-content) minmax(0,1fr);grid-template-rows:minmax(65px,1fr) 12px;column-gap:7px;row-gap:2px;align-items:stretch;min-height:0;}
#${ID} .dbn227-history-y{display:flex;flex-direction:column;justify-content:space-between;padding:4px 0 3px;color:#c7d6cd;font-size:10px;line-height:1;min-width:0;text-align:right;font-variant-numeric:tabular-nums;}
#${ID} .dbn227-history-plot{min-width:0;min-height:65px;position:relative;}
#${ID} .dbn227-history-plot svg{position:absolute;inset:0;width:100%;height:100%;display:block;overflow:hidden;}
/* Absolute overlay: tooltip, cursor, peak and selection never affect row height. */
#${ID} .dbn227-history-plot{cursor:crosshair;touch-action:pan-y pinch-zoom;}
#${ID} .dbn227-history-plot:focus-visible{outline:1px solid #a5dfc0;outline-offset:3px;border-radius:2px;}
#${ID} .dbn231-history-tip{position:absolute;top:2px;left:clamp(0px,var(--dbn231-tip-left,0px),max(0px,calc(100% - 184px)));z-index:4;width:min(184px,100%);min-width:0;padding:5px 7px;border:1px solid #70927b;border-radius:5px;background:#121b17;color:#f1f7f3;box-shadow:0 3px 12px #0008;pointer-events:none;font-variant-numeric:tabular-nums;}
#${ID} .dbn231-history-tip[hidden]{display:none!important;}
#${ID} .dbn231-tip-head{display:flex;align-items:baseline;justify-content:space-between;gap:4px;min-width:0;}
#${ID} .dbn231-tip-value{color:#f2f8f4;font-size:13px;font-weight:800;line-height:15px;white-space:nowrap;}
#${ID} .dbn231-tip-peak{font-size:9px;font-weight:800;color:#f2cd81;white-space:nowrap;}
#${ID} .dbn231-tip-peak[hidden]{display:none!important;}
#${ID} .dbn231-tip-time{font-size:10px;color:#becfc5;line-height:14px;white-space:nowrap;}
#${ID} .dbn231-tip-delta{font-size:10px;font-weight:700;color:#c7d6cd;line-height:13px;overflow-wrap:anywhere;}
#${ID} .dbn231-tip-delta[data-direction="up"]{color:#98e6b3;}
#${ID} .dbn231-tip-delta[data-direction="down"]{color:#ff979d;}
#${ID} .dbn231-announcement{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0;}
@media(max-width:760px){#${ID} .dbn231-history-tip{top:auto;bottom:calc(100% + 3px);}}
#${ID} .dbn227-history-x{grid-column:2;position:relative;min-width:0;height:12px;color:#bfd0c5;font-size:10px;line-height:12px;font-variant-numeric:tabular-nums;}
#${ID} .dbn227-history-x span{position:absolute;top:0;width:25%;white-space:nowrap;overflow:visible;text-align:center;}
#${ID} .dbn227-history-x span:nth-child(1){left:0;text-align:left;}
#${ID} .dbn227-history-x span:nth-child(2){left:12.5%;}
#${ID} .dbn227-history-x span:nth-child(3){left:37.5%;}
#${ID} .dbn227-history-x span:nth-child(4){left:62.5%;}
#${ID} .dbn227-history-x span:nth-child(5){right:0;text-align:right;}
#${ID} .dbn227-history-x span[hidden]{display:none!important;}
@media(max-width:1100px){#${ID} .dbn227-history-x span{width:33.3333%;}#${ID} .dbn227-history-x span:nth-child(2),#${ID} .dbn227-history-x span:nth-child(4){display:none!important;}#${ID} .dbn227-history-x span:nth-child(3){left:33.3333%;}}
@media(max-width:400px){#${ID} .dbn227-history-x{font-size:9px;}}
#${ID} .dbn227-history-note{height:26px;margin-top:4px;color:#b6c8be;font-size:10px;line-height:13px;overflow:hidden;}
@media(max-width:760px){#${ID} .dbn227-history-stat{display:block;}#${ID} .dbn227-history-stat-value{display:block;}}
@media(max-width:600px){#${ID} .dbn227-grid{grid-template-columns:minmax(0,1fr);}#${ID} .dbn227-grid .dbn227-cell+.dbn227-cell{border-left:0;border-top:1px solid #3e2528;}#${ID} .dbn227-history-stat{display:flex;}#${ID} .dbn227-history-stat-value{display:inline;}#${ID} .dbn227-history-chart{grid-template-rows:minmax(72px,1fr) 12px;}#${ID} .dbn227-history-plot{min-height:72px;}}
/* Channel activity is a separate group from the viewer total and its five-minute change. */
#${ID} .dbn227-activity{min-width:0;margin:8px 0 1px;padding:7px 9px;border:1px solid #4c373a;border-radius:5px;background:#181314;container-type:inline-size;}
#${ID} .dbn227-activity-header{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:baseline;min-height:15px;font-variant-numeric:tabular-nums;}
#${ID} .dbn227-activity-header .dbn227-label{color:#e0babd;font-size:10px;white-space:nowrap;}
#${ID} .dbn227-activity-percent{color:#9fe4b9;font-size:11px;font-weight:800;line-height:15px;text-align:right;white-space:nowrap;}
#${ID} .dbn227-activity-track{width:100%;height:12px;margin:5px 0;border-radius:4px;border:1px solid #70454a;background:#793d44;overflow:hidden;}
#${ID} .dbn227-activity-fill{height:100%;width:0;background:#62b88c;border-radius:3px 0 0 3px;}
#${ID} .dbn227-activity-counts{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:center;gap:4px 8px;color:#e4b8bc;font-size:11px;line-height:14px;font-variant-numeric:tabular-nums;}
#${ID} .dbn227-activity-active,#${ID} .dbn227-activity-inactive{min-width:0;font-weight:700;overflow-wrap:anywhere;}
#${ID} .dbn227-activity-active{color:#a8e0c0;}
#${ID} .dbn227-activity-inactive{color:#e7b2b7;text-align:right;}
#${ID} .dbn227-activity-active:before,#${ID} .dbn227-activity-inactive:before{content:'';display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:5px;vertical-align:0;background:#62b88c;}
#${ID} .dbn227-activity-inactive:before{background:#a45c64;}
#${ID} .dbn227-activity[data-state="waiting"] .dbn227-activity-track{background:#262222;border-color:#3f3032;}
#${ID} .dbn227-activity[data-state="waiting"] .dbn227-activity-fill{background:transparent;}
#${ID} .dbn227-activity[data-state="waiting"] .dbn227-activity-active:before,#${ID} .dbn227-activity[data-state="waiting"] .dbn227-activity-inactive:before{background:#777;}
#${ID} .dbn227-activity[data-state="waiting"] .dbn227-activity-percent,#${ID} .dbn227-activity[data-state="waiting"] .dbn227-activity-active,#${ID} .dbn227-activity[data-state="waiting"] .dbn227-activity-inactive,#${ID} .dbn227-activity[data-state="stale"] .dbn227-activity-percent,#${ID} .dbn227-activity[data-state="stale"] .dbn227-activity-active,#${ID} .dbn227-activity[data-state="stale"] .dbn227-activity-inactive{color:#c8b9ba;}
#${ID} .dbn227-activity[data-state="stale"] .dbn227-activity-track{opacity:.62;}
@media(max-width:390px),(min-width:601px) and (max-width:760px){#${ID} .dbn227-activity-header{grid-template-columns:minmax(0,1fr);gap:0;}#${ID} .dbn227-activity-percent{text-align:left;}#${ID} .dbn227-activity-counts{font-size:10px;}}
@container(max-width:300px){#${ID} .dbn227-activity-header{grid-template-columns:minmax(0,1fr);gap:0;}#${ID} .dbn227-activity-percent{text-align:left;}#${ID} .dbn227-activity-counts{font-size:10px;}}
#${ID} .dbn227-momentum{min-height:15px;margin-top:1px;font-size:12px;font-weight:900;line-height:15px;font-variant-numeric:tabular-nums;color:#c8b9ba;border-left:2px solid #6a5558;padding:0 6px;border-radius:2px;width:fit-content;max-width:100%;background:#242022;overflow-wrap:anywhere;}
#${ID} .dbn227-momentum[data-direction="up"]{border-left-color:#7bd8a2;background:linear-gradient(90deg,#244032,#17251f);}
#${ID} .dbn227-momentum[data-direction="down"]{border-left-color:#ff8b92;background:linear-gradient(90deg,#47282c,#271a1c);}
#${ID} .dbn227-momentum[data-direction="same"]{border-left-color:#b5c1c0;background:#282d2c;}
#${ID} .dbn227-momentum[data-direction="up"],#${ID} .dbn227-movement[data-direction="up"],#${ID} .dbn227-movement[data-direction="new"]{color:#8ce2ad!important;}
#${ID} .dbn227-momentum[data-direction="down"],#${ID} .dbn227-movement[data-direction="down"]{color:#ff8b92!important;}
#${ID} .dbn255-yesterday{min-height:15px;margin-top:3px;padding:1px 6px;border-left:2px solid #6a5558;border-radius:2px;width:fit-content;max-width:100%;background:#201d1e;color:#c8b9ba;font:700 11px/15px Arial,sans-serif;font-variant-numeric:tabular-nums;overflow-wrap:anywhere;}
#${ID} .dbn255-yesterday[data-direction="up"]{border-left-color:#7bd8a2;background:linear-gradient(90deg,#20352a,#16221d);color:#a0e2bb;}
#${ID} .dbn255-yesterday[data-direction="down"]{border-left-color:#ff8b92;background:linear-gradient(90deg,#3d2428,#25191c);color:#ffabb1;}
#${ID} .dbn255-yesterday[data-direction="same"]{border-left-color:#b5c1c0;background:#252b2a;color:#c4d0ce;}
#${ID} .dbn255-yesterday[data-direction="pending"]{color:#c8b9ba;}
/* A small, fixed-height audience sub-card; no extra feed, movement, or animation. */
#${ID} .dbn227-rising{min-width:0;margin-top:8px;padding:7px 9px;border:1px solid #3c5a4d;border-left:3px solid #78c7a4;border-radius:5px;background:linear-gradient(105deg,#1d3027,#131c17 72%);}
#${ID} .dbn227-rising-head{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px;align-items:baseline;margin-bottom:4px;}
#${ID} .dbn227-rising-head .dbn227-label{color:#a5dfc0;font-size:10px;}
#${ID} .dbn227-rising-window{white-space:nowrap;color:#b6c8be;font-size:10px;}
#${ID} .dbn227-rising-body{display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:27px;align-items:center;}
#${ID} .dbn227-rising-link{display:grid;grid-template-columns:minmax(0,1fr) max-content;gap:8px;align-items:center;min-width:0;min-height:0;height:100%;text-decoration:none!important;color:#fff!important;font-weight:800;font-size:13px;}
#${ID} .dbn227-rising-link[hidden],#${ID} .dbn227-rising-empty[hidden]{display:none!important;}
#${ID} .dbn227-rising-name{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:#f1f7f4!important;}
#${ID} .dbn227-rising-count{color:#8ce2ad!important;font-size:12px;font-variant-numeric:tabular-nums;white-space:nowrap;text-align:right;}
#${ID} .dbn227-rising-link:hover .dbn227-rising-name,#${ID} .dbn227-rising-link:focus-visible .dbn227-rising-name{text-decoration:underline;color:#b8f2d4!important;}
#${ID} .dbn227-rising-link:focus-visible{outline:2px solid #a8e6c8;outline-offset:2px;}
#${ID} .dbn227-rising-empty{font-size:11px;color:#c0cec5;line-height:1.3;overflow-wrap:anywhere;}
@media(max-width:650px){#${ID} .dbn227-rising-head{grid-template-columns:minmax(0,1fr);gap:1px;}#${ID} .dbn227-rising-body{grid-template-rows:48px;}#${ID} .dbn227-rising-link{grid-template-columns:minmax(0,1fr);gap:2px;align-content:center;}#${ID} .dbn227-rising-name{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;white-space:normal;overflow-wrap:anywhere;line-height:1.15;}#${ID} .dbn227-rising-count{text-align:left;}}
/* A static amber-accented daily peak directly beneath Fastest Rising Channel. */
#${ID} .dbn227-daily-peak{min-width:0;margin-top:8px;padding:7px 9px;border:1px solid #705a38;border-left:3px solid #e9b968;border-radius:5px;background:linear-gradient(105deg,#30261a,#1b1711 76%);}
#${ID} .dbn227-daily-head{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px;align-items:baseline;min-width:0;}
#${ID} .dbn227-daily-head .dbn227-label{font-size:10px;color:#f4cf8a;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
#${ID} .dbn227-daily-coverage{font-size:10px;color:#dcc8a4;white-space:nowrap;}
#${ID} .dbn227-daily-coverage[data-state="complete"]{color:#a5dfc0;}
#${ID} .dbn227-daily-value{font-size:18px;font-weight:800;color:#ffe3ac;line-height:24px;height:24px;margin-top:3px;font-variant-numeric:tabular-nums;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
#${ID} .dbn227-daily-time{font-size:10px;color:#dcc8a4;line-height:14px;height:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
@media(max-width:340px){#${ID} .dbn227-daily-head{grid-template-columns:minmax(0,1fr);gap:1px;}#${ID} .dbn227-daily-head .dbn227-label{white-space:normal;}}
#${ID} .dbn227-rank-header{display:flex;align-items:center;justify-content:space-between;gap:6px;min-width:0;}
#${ID} .dbn227-rank-window{font-size:10px;font-weight:600;color:#c8b9ba;white-space:nowrap;text-align:right;}
#${ID} .dbn227-rank-header{flex-wrap:wrap;gap:5px 8px}
#${ID} .dbn253-rank-tools{display:flex;align-items:center;justify-content:flex-end;gap:6px;flex-wrap:wrap;min-width:0;margin-left:auto}
#${ID} .dbn253-leaderboard-toggle{display:inline-flex;align-items:center;gap:2px;padding:2px;border:1px solid #664247;border-radius:5px;background:#210f13;flex:none}
#${ID} .dbn253-leaderboard-button{padding:3px 8px!important;min-width:35px!important;margin:0!important;background:transparent!important;border:1px solid transparent!important;border-radius:3px!important;color:#e0bfc1!important;font:800 10px/14px Arial,sans-serif!important;cursor:pointer;text-shadow:none!important;box-shadow:none!important;transition:none!important;animation:none!important;transform:none!important}
#${ID} .dbn253-leaderboard-button{white-space:nowrap;}
#${ID} .dbn253-leaderboard-button[aria-pressed="true"]{color:#fff!important;background:#772b35!important;border-color:#c3616a!important}
#${ID} .dbn253-leaderboard-button:hover,#${ID} .dbn253-leaderboard-button:focus-visible{border-color:#f1a4a8!important;outline:none!important}
#${ID} .dbn227-movement[data-direction="coverage"]{font-size:10px!important;color:#b9d8c6!important}
#${ID} .dbn227-rank-window{white-space:normal}
@media(max-width:640px){#${ID} .dbn253-rank-tools{justify-content:flex-end;gap:5px}#${ID} .dbn253-leaderboard-button{padding:3px 6px!important}}
#${ID} .dbn227-movement{font-size:11px;font-weight:800;color:#c8b9ba!important;text-align:center;font-variant-numeric:tabular-nums;white-space:nowrap;}
#${ID} .dbn227-trending{display:flex;flex-direction:column;}
#${ID} .dbn227-trends{flex:1 1 auto;min-height:155px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px 22px;margin-top:7px;align-items:stretch;}
#${ID} .dbn227-trend-column{display:grid;grid-template-rows:repeat(5,minmax(27px,1fr));gap:3px;min-width:0;align-items:stretch;}
#${ID} .dbn227-trend-column[hidden]{display:none;}
#${ID} .dbn227-spotlight-cell{padding:11px 14px;background:radial-gradient(ellipse at 8% 0%,#4a191d 0%,transparent 80%),linear-gradient(130deg,#2a1014,#150c0e);border-left:1px solid #9f343c!important;box-shadow:inset 0 0 17px #e02c301c;}
#${ID} .dbn227-spotlight-cell .dbn227-label{font-size:12px;letter-spacing:1px;font-weight:900;color:#ff989e;text-shadow:0 0 9px #ff364650;}
#${ID} .dbn227-spotlights{display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:repeat(3,44px);gap:7px;margin-top:9px;}
#${ID} .dbn227-spotlight{display:flex;align-items:center;justify-content:space-between;gap:9px;min-width:0;min-height:0;height:100%;padding:6px 10px;background:linear-gradient(110deg,#3b161a,#211013);border:1px solid #ab4049;border-left:3px solid #ff5964;border-radius:5px;box-shadow:0 2px 7px #0006;color:#fff!important;font-weight:800;font-size:13px;text-align:left;text-decoration:none!important;overflow-wrap:anywhere;}
#${ID} .dbn227-spotlight-name{flex:1 1 auto;min-width:0;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere;line-height:1.2;}
#${ID} .dbn227-spotlight:after{content:'›';flex:0 0 auto;color:#ff9ba1;font-size:22px;line-height:1;font-weight:800;}
#${ID} .dbn227-spotlight:hover,#${ID} .dbn227-spotlight:focus-visible{color:#fff!important;background:linear-gradient(110deg,#641d26,#351218);border-color:#ff969a;box-shadow:0 0 10px #e73a4555;}
#${ID} .dbn227-spotlight:focus-visible{outline:2px solid #ffb0b5;outline-offset:2px;}
#${ID} .dbn227-spotlight[hidden]{display:none;}
#${ID} .dbn227-spotlight-note{margin-top:7px;min-height:28px;color:#c8b9ba;font-size:10px;line-height:1.4;}
#${ID} .dbn227-spotlights .dbn227-empty{grid-row:1/-1;align-self:center;padding:0 6px;}
#${ID} .dbn227-trend{display:grid;grid-template-columns:24px minmax(0,1fr) 36px minmax(34px,max-content);gap:6px;align-items:center;min-height:27px;padding:3px 5px;border-bottom:1px solid #45272a;color:#fff!important;text-decoration:none!important;font-weight:700;font-size:13px;text-align:left;}
#${ID} .dbn227-trend[hidden]{display:none;}
/* Warm podium accents, equal row heights and no animation. */
#${ID} .dbn227-trend.dbn227-podium{border-radius:4px;box-shadow:inset 3px 0 var(--dbn227-medal);background:linear-gradient(100deg,var(--dbn227-medal-bg),#171011);font-weight:800;}
#${ID} .dbn227-podium-1{--dbn227-medal:#f5cb72;--dbn227-medal-bg:#392a17;}
#${ID} .dbn227-podium-2{--dbn227-medal:#d4dce8;--dbn227-medal-bg:#292a2d;}
#${ID} .dbn227-podium-3{--dbn227-medal:#e1a381;--dbn227-medal-bg:#35231c;}
#${ID} .dbn227-podium .dbn227-rank,#${ID} .dbn227-podium .dbn227-trend-count{color:var(--dbn227-medal)!important;}
#${ID} .dbn227-podium .dbn227-name{color:#fff!important;}
#${ID} .dbn227-trend:last-child{border-bottom-color:transparent;}
#${ID} .dbn227-trend:hover .dbn227-name,#${ID} .dbn227-trend:focus-visible .dbn227-name{color:#ff8c90;text-decoration:underline;}
#${ID} .dbn227-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
#${ID} .dbn227-rank{color:#ff969a;font-variant-numeric:tabular-nums;font-weight:800;}
#${ID} .dbn227-trend-count{font-variant-numeric:tabular-nums;color:#ff969a;text-align:right;}
#${ID} .dbn227-empty{font-size:11px;color:#c8b9ba;grid-column:1/-1;}
#${ID} .dbn227-empty[hidden]{display:none;}
/* Independent compact discovery footer, fixed-height slots prevent layout jumping. */
#${ID} .dbn267-recent-records{margin:9px 0 10px;padding:10px;border:1px solid #6b5336;border-radius:5px;background:linear-gradient(110deg,#2b2119,#1b1716);}
#${ID} .dbn267-record-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:5px 10px;margin-bottom:8px;}
#${ID} .dbn267-record-head .dbn227-label{color:#ffdf9b;}
#${ID} .dbn267-record-summary,#${ID} .dbn267-record-empty{color:#d5baa0;font-size:11px;line-height:1.4;}
#${ID} .dbn267-record-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;}
#${ID} .dbn267-record-row{display:flex;align-items:center;justify-content:space-between;gap:10px;min-width:0;padding:8px 10px;background:#211b16;border:1px solid #614c35;border-left:3px solid #dbb66e;border-radius:4px;text-decoration:none;color:#ffe0a3;}
#${ID} .dbn267-record-row:hover,#${ID} .dbn267-record-row:focus-visible{background:#38291e;color:#fff0c9;text-decoration:none;border-color:#dfb778;}
#${ID} .dbn267-record-main{min-width:0;display:flex;flex-direction:column;gap:2px;}
#${ID} .dbn267-record-name{font-size:12px;font-weight:800;line-height:1.3;overflow-wrap:anywhere;}
#${ID} .dbn267-record-age{font-size:10px;color:#d2bda5;}
#${ID} .dbn267-record-viewers{flex-shrink:0;font-size:13px;font-weight:800;white-space:nowrap;color:#ffdc91;}
@media(max-width:600px){#${ID} .dbn267-record-grid{grid-template-columns:1fr;}}
#${ID} .dbn263-record-book{border-top:1px solid #67492c;background:linear-gradient(110deg,#271b16,#131111);}
#${ID} .dbn263-record-toggle{display:flex;width:100%;justify-content:space-between;align-items:center;gap:10px;padding:12px 14px;background:transparent;border:0;text-align:left;cursor:pointer;color:#f7d697;}
#${ID} .dbn263-record-toggle .dbn227-label{color:#f7d697;letter-spacing:1px;}
#${ID} .dbn263-record-cue{color:#d4b894;font-size:11px;}
#${ID} .dbn263-record-toggle:hover,#${ID} .dbn263-record-toggle:focus-visible{background:#38291e;}
#${ID} .dbn263-record-body{padding:0 14px 12px;}
#${ID} .dbn263-record-status,#${ID} .dbn263-record-foot{color:#ceb9a4;line-height:1.4;font-size:11px;}
#${ID} .dbn263-record-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px;margin:9px 0;}
#${ID} .dbn263-record-card{min-width:0;border:1px solid #574331;border-left:3px solid #e6bc77;background:#211919;border-radius:5px;padding:10px 11px;}
#${ID} .dbn263-record-label{font-size:11px;font-weight:800;color:#e9b89b;text-transform:uppercase;letter-spacing:.45px;line-height:1.3;}
#${ID} .dbn263-record-value{font-weight:850;font-size:20px;color:#ffe0a3;margin:6px 0 3px;overflow-wrap:anywhere;}
#${ID} .dbn263-record-detail{font-size:12px;font-weight:700;color:#f1c6a5;display:block;overflow-wrap:anywhere;}
#${ID} a.dbn263-record-detail:hover,#${ID} a.dbn263-record-detail:focus-visible{text-decoration:underline;color:#fff0c9;}
#${ID} .dbn263-record-date{font-size:10px;line-height:1.35;color:#cdbdb1;margin-top:5px;}
#${ID} .dbn263-record-book [hidden]{display:none!important;}
@media(max-width:950px){#${ID} .dbn263-record-grid{grid-template-columns:repeat(2,minmax(0,1fr));}}
@media(max-width:430px){#${ID} .dbn263-record-value{font-size:16px;}#${ID} .dbn263-record-card{padding:8px;}#${ID} .dbn263-record-grid{gap:6px;}}
#${ID} .dbn262-program-board{border-top:1px solid #633f32;background:linear-gradient(115deg,#221a16,#121111);}
#${ID} .dbn262-program-toggle{display:flex;width:100%;align-items:center;justify-content:space-between;gap:10px;text-align:left;padding:12px 14px;color:#ffd6a0;background:transparent;border:0;cursor:pointer;}
#${ID} .dbn262-program-toggle .dbn227-label{color:#f4c78c;letter-spacing:1px;}
#${ID} .dbn262-toggle-note{font-size:11px;color:#dfb384;}
#${ID} .dbn262-program-toggle:hover,#${ID} .dbn262-program-toggle:focus-visible{background:#382921;}
#${ID} .dbn262-program-body{padding:0 14px 12px;}
#${ID} .dbn262-program-meta,#${ID} .dbn262-program-foot,#${ID} .dbn262-program-status{font-size:11px;color:#cdbeb4;line-height:1.4;}
#${ID} .dbn262-program-status{margin:6px 0 8px;color:#f2ce9e;}
#${ID} .dbn262-program-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;}
#${ID} .dbn262-program-column{display:flex;flex-direction:column;gap:4px;}
#${ID} .dbn262-program-row{display:grid;grid-template-columns:26px minmax(0,1fr) minmax(90px,auto);align-items:center;gap:5px;padding:8px 9px;border:1px solid #46322d;border-radius:4px;color:#f5e9e0;background:#1b1615;text-decoration:none;min-height:46px;}
#${ID} .dbn262-program-row:hover,#${ID} .dbn262-program-row:focus-visible{border-color:#e9ae74;background:#34231e;}
#${ID} .dbn262-program-medal-1{border-left:3px solid #f3cf76;background:#312719;}
#${ID} .dbn262-program-medal-2{border-left:3px solid #c5d2e0;background:#24252a;}
#${ID} .dbn262-program-medal-3{border-left:3px solid #d8a089;background:#30231f;}
#${ID} .dbn262-program-rank{color:#f0c896;font-weight:800;align-self:start;}
#${ID} .dbn262-program-titles,#${ID} .dbn262-program-stats{display:flex;flex-direction:column;gap:3px;min-width:0;}
#${ID} .dbn262-program-title{font-weight:700;font-size:13px;line-height:1.3;overflow-wrap:anywhere;}
#${ID} .dbn262-program-channel{font-size:11px;color:#f5b3a1;overflow-wrap:anywhere;}
#${ID} .dbn262-program-stats{text-align:right;}
#${ID} .dbn262-program-avg{color:#ffdc9f;font-weight:800;font-size:15px;}
#${ID} .dbn262-program-details{color:#cdbeb4;font-size:10px;}
#${ID} .dbn262-program-foot{margin-top:8px;}
#${ID} .dbn262-program-board [hidden]{display:none!important;}
@media(max-width:760px){#${ID} .dbn262-program-list{grid-template-columns:minmax(0,1fr);gap:4px;}#${ID} .dbn262-program-row{grid-template-columns:22px minmax(0,1fr) minmax(75px,auto);padding:7px;}}
#${ID} .dbn227-gems{display:grid;grid-template-columns:minmax(130px,0.7fr) minmax(0,3fr);align-items:center;gap:12px;padding:10px 14px;border-top:1px solid #3b5550;background:linear-gradient(110deg,#152321,#101615 46%,#111111);}
#${ID} .dbn227-gems-title{min-width:0;}
#${ID} .dbn227-gems-title .dbn227-label{color:#a0d8c2;font-size:12px;letter-spacing:1px;}
#${ID} .dbn227-gems-caption{font-size:10px;color:#b6c8c1;margin-top:4px;line-height:1.3;}
#${ID} .dbn227-gem-list{min-width:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));grid-template-rows:40px;gap:9px;}
#${ID} .dbn227-gem{display:flex;min-width:0;min-height:0;height:100%;align-items:center;justify-content:space-between;gap:8px;padding:5px 10px;border-radius:5px;border:1px solid #45665b;border-left:3px solid #72b6a1;background:linear-gradient(110deg,#20322d,#18201e);color:#fff!important;font-size:12px;font-weight:800;text-decoration:none!important;text-align:left;}
#${ID} .dbn227-gem[hidden]{display:none!important;}
#${ID} .dbn227-gem-name{color:#f0f4f1!important;flex:1 1 auto;min-width:0;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere;line-height:1.2;}
#${ID} .dbn227-gem-count{flex:0 0 auto;white-space:nowrap;font-size:10px;font-weight:800;color:#a5dfc4!important;font-variant-numeric:tabular-nums;}
#${ID} .dbn227-gem:hover,#${ID} .dbn227-gem:focus-visible{background:#293e36;border-color:#94d8bc;box-shadow:0 0 8px #88d5b52b;}
#${ID} .dbn227-gem:focus-visible{outline:2px solid #b0e6ce;outline-offset:2px;}
#${ID} .dbn227-gem-list .dbn227-empty{grid-row:1/-1;align-self:center;color:#bdcbc5;}
@media(max-width:760px){#${ID} .dbn227-gems{grid-template-columns:minmax(0,1fr);gap:8px;}}
@media(max-width:600px){#${ID} .dbn227-gem-list{grid-template-columns:minmax(0,1fr);grid-template-rows:repeat(3,40px);gap:7px;}}
@media(max-width:760px){#${ID} .dbn227-discovery{grid-template-columns:minmax(0,1fr);}#${ID} .dbn227-spotlight-cell{border-left:0!important;border-top:1px solid #9f343c;}#${ID} .dbn227-spotlights{grid-template-columns:repeat(3,minmax(0,1fr));grid-template-rows:44px;}}
@media(max-width:600px){#${ID} .dbn227-spotlights{grid-template-columns:minmax(0,1fr);grid-template-rows:repeat(3,44px);}}
@media(max-width:480px){#${ID} .dbn227-trends{min-height:305px;grid-template-columns:minmax(0,1fr);grid-template-rows:repeat(2,minmax(0,1fr));}#${ID} .dbn227-trends .dbn227-empty{grid-row:1/-1;align-self:center;}#${ID} .dbn227-name{white-space:normal;overflow-wrap:anywhere;}}
@media(max-width:340px){#${ID} .dbn227-cell{padding:8px;}#${ID} .dbn227-value{font-size:16px;}#${ID} .dbn227-trend{grid-template-columns:20px minmax(0,1fr) 31px minmax(26px,max-content);gap:4px;}}
#${ID} .dbn234-heatmap{border-top:1px solid #694047;background:#140e10;}
#${ID} .dbn234-heat-toggle{box-sizing:border-box!important;display:flex!important;align-items:center;justify-content:space-between;gap:10px;width:100%!important;min-height:38px!important;padding:9px 14px!important;margin:0!important;text-align:left;background:linear-gradient(90deg,#291417,#180f11)!important;border:0!important;border-radius:0!important;box-shadow:none!important;cursor:pointer;color:#ffb9bd!important;}
#${ID} .dbn234-heat-toggle:hover{background:#35181d!important;}
#${ID} .dbn234-heat-label{color:#ffc2c6;font-size:12px;letter-spacing:.9px;}
#${ID} .dbn234-heat-right{display:flex;align-items:center;gap:10px;flex-shrink:0;color:#d8bfc0;font:11px Arial,sans-serif;}
#${ID} .dbn234-heat-chevron{font-size:17px;color:#f8989e;line-height:14px;}
#${ID} .dbn234-heat-body{box-sizing:border-box;padding:10px 14px 10px;background:#120f10;}
#${ID} .dbn234-heat-body[hidden]{display:none!important;}
#${ID} .dbn234-heat-top,#${ID} .dbn234-heat-summary{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:4px 12px;min-height:18px;color:#d9c4c5;font:11px/15px Arial,sans-serif;}
#${ID} .dbn234-heat-summary{margin:3px 0 5px;color:#ffc2c6;font-weight:700;}
#${ID} .dbn234-heat-legend{display:flex;align-items:center;gap:4px;white-space:nowrap;}
#${ID} .dbn234-heat-swatch{display:inline-block;width:11px;height:9px;border-radius:2px;}
#${ID} .dbn234-heat-nodata{margin-left:5px;}
#${ID} .dbn234-heat-scroll{overflow-x:auto;overscroll-behavior-x:contain;padding-bottom:3px;}
#${ID} .dbn234-heat-grid{display:grid;gap:2px;min-width:595px;}
#${ID} .dbn234-heat-row{display:grid;grid-template-columns:68px repeat(24,minmax(0,1fr));gap:3px;align-items:center;}
#${ID} .dbn234-heat-day{color:#d6bdbf;font:11px/14px Arial,sans-serif;white-space:nowrap;}
#${ID} .dbn234-heat-hour{grid-column:span 3;white-space:nowrap;color:#c2abad;font:10px/12px Arial,sans-serif;}
#${ID} .dbn234-heat-cell{box-sizing:border-box!important;display:block!important;width:100%!important;height:14px!important;padding:0!important;margin:0!important;min-width:0!important;min-height:0!important;border:1px solid rgba(255,255,255,.07)!important;border-radius:3px!important;box-shadow:none!important;cursor:pointer;transition:none!important;animation:none!important;}
#${ID} .dbn234-heat-cell:hover,#${ID} .dbn234-heat-cell:focus-visible{outline:2px solid #fff0f0!important;outline-offset:0!important;z-index:1;}
#${ID} .dbn234-heat-toggle:focus-visible{outline:2px solid #ffb3b6!important;outline-offset:-3px!important;}
#${ID} .dbn234-heat-cell[data-level="0"],#${ID} .dbn234-heat-swatch[data-level="0"]{background:#49282c!important;}
#${ID} .dbn234-heat-cell[data-level="1"],#${ID} .dbn234-heat-swatch[data-level="1"]{background:#733139!important;}
#${ID} .dbn234-heat-cell[data-level="2"],#${ID} .dbn234-heat-swatch[data-level="2"]{background:#a6424c!important;}
#${ID} .dbn234-heat-cell[data-level="3"],#${ID} .dbn234-heat-swatch[data-level="3"]{background:#d65058!important;}
#${ID} .dbn234-heat-cell[data-level="4"],#${ID} .dbn234-heat-swatch[data-level="4"]{background:#ff888b!important;}
#${ID} .dbn234-heat-cell[data-level="missing"],#${ID} .dbn234-heat-swatch[data-level="missing"]{background:repeating-linear-gradient(135deg,#231e20 0,#231e20 3px,#2d2527 3px,#2d2527 5px)!important;}
#${ID} .dbn234-heat-cell[data-level="future"]{background:#171416!important;border-color:#292126!important;}
#${ID} .dbn234-heat-detail{color:#e5ccce;font:11px/15px Arial,sans-serif;min-height:17px;margin-top:4px;padding:2px 0;overflow-wrap:anywhere;}
@media(max-width:760px){#${ID} .dbn234-heat-toggle{padding:8px 10px!important;}#${ID} .dbn234-heat-label{font-size:11px;letter-spacing:.4px;}#${ID} .dbn234-heat-right{font-size:10px;gap:5px;}#${ID} .dbn234-heat-body{padding:8px 10px;}#${ID} .dbn234-heat-top,#${ID} .dbn234-heat-summary{justify-content:flex-start;}#${ID} .dbn234-heat-cell{height:17px!important;}#${ID} .dbn234-heat-detail{min-height:30px;}}
/* V261 — compact audience observations within each Recently Aired title row. */
#${ID} .dbn261-program-audience[hidden],#${ID} .dbn261-program-meter[hidden]{display:none!important}
#${ID} .dbn261-program-audience{min-width:0;margin-top:2px}
#${ID} .dbn261-program-audience-line{display:flex;flex-wrap:wrap;align-items:baseline;gap:3px 12px;color:#c6dbcf;font:11px/15px Arial,sans-serif;font-variant-numeric:tabular-nums}
#${ID} .dbn261-program-avg{color:#a4e7bb;font-weight:800}
#${ID} .dbn261-program-peak{color:#f5cc89;font-weight:700}
#${ID} .dbn261-program-samples{color:#b6c9bf;font-size:10px}
#${ID} .dbn261-program-audience[data-state="pending"] .dbn261-program-avg{color:#bdcfc5;font-weight:400;font-size:10px}
#${ID} .dbn261-program-meter{height:4px;border-radius:3px;background:#3a5046;overflow:hidden;margin-top:4px}
#${ID} .dbn261-program-meter-fill{display:block;width:0;height:100%;background:#76c79a}
#${ID} .dbn251-program-history{margin:12px 0 0;padding:10px;border:1px solid #496e60;border-radius:6px;background:linear-gradient(125deg,#1b322a,#101f1a);min-width:0}
#${ID} .dbn251-program-head{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:7px}
#${ID} .dbn251-program-heading{font:800 12px/16px Arial,sans-serif;color:#b7e7cf;letter-spacing:.7px;text-transform:uppercase}
#${ID} .dbn251-program-refresh{padding:3px 8px!important;background:#244137!important;border:1px solid #547d6b!important;border-radius:4px!important;color:#d7f7e6!important;font:700 10px/15px Arial,sans-serif!important;cursor:pointer;text-shadow:none!important;box-shadow:none!important}
#${ID} .dbn251-program-refresh:disabled{cursor:default;opacity:.5}
#${ID} .dbn251-program-refresh:not(:disabled):hover,#${ID} .dbn251-program-refresh:focus-visible{border-color:#b4eaca!important;background:#365c4b!important;outline:0}
#${ID} .dbn251-program-row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:8px;padding:7px 0;border-top:1px solid #365247;min-width:0}
#${ID} .dbn251-program-row[hidden]{display:none!important}
#${ID} .dbn251-program-row[data-current="true"]{padding:7px 8px;border:1px solid #71b694;border-radius:4px;background:#233e32}
#${ID} .dbn251-program-info{display:grid;gap:3px;min-width:0}
#${ID} .dbn251-program-label{color:#b5cbbf;font:700 9px/12px Arial,sans-serif;letter-spacing:.2px;text-transform:uppercase}
#${ID} .dbn251-program-row[data-current="true"] .dbn251-program-label{color:#a4ebbe}
#${ID} .dbn251-program-title{color:#f0f9f3;font:700 13px/17px Arial,sans-serif;white-space:normal;overflow-wrap:anywhere;min-width:0}
#${ID} .dbn251-program-time{color:#bdcfc5;font:11px/15px Arial,sans-serif;text-align:right;white-space:nowrap}
#${ID} .dbn251-program-note{margin-top:6px;color:#bdcfc5;font:11px/15px Arial,sans-serif;overflow-wrap:anywhere}
@media(max-width:500px){#${ID} .dbn251-program-row{grid-template-columns:minmax(0,1fr);gap:3px}#${ID} .dbn251-program-time{text-align:left}}
/* V241: Channel history is collapsed by default; no added height beyond its toggle. */
#${ID} .dbn241-channel-toggle{box-sizing:border-box!important;width:100%;min-width:0;display:flex;align-items:center;justify-content:space-between;gap:7px;margin:8px 0 0!important;padding:7px 9px!important;border:1px solid #426779!important;border-radius:5px!important;background:#17282e!important;color:#bfe7f5!important;font:800 11px/15px Arial,sans-serif!important;text-transform:uppercase;letter-spacing:.5px;text-align:left;cursor:pointer;box-shadow:none!important}
#${ID} .dbn241-channel-toggle:hover,#${ID} .dbn241-channel-toggle:focus-visible{border-color:#9bdded!important;background:#25404a!important;outline:0}
#${ID} .dbn241-channel-toggle:disabled{opacity:.6;cursor:default}
/* V257: same-time channel comparison inside the expanded channel history only. */
#${ID} .dbn257-channel-yesterday{border:1px solid #486458;border-left:3px solid #7cbea0;border-radius:5px;margin:0 0 10px;padding:8px 10px;background:linear-gradient(110deg,#1a302a,#182329);min-width:0;overflow-wrap:anywhere;}
#${ID} .dbn257-yesterday-top{display:flex;align-items:center;justify-content:space-between;gap:5px 12px;flex-wrap:wrap;}
#${ID} .dbn257-yesterday-label{font-size:10px;text-transform:uppercase;font-weight:800;letter-spacing:.6px;color:#a9d4bb;}
#${ID} .dbn257-yesterday-current{color:#eefaf4;font-size:16px;font-weight:800;line-height:1.25;font-variant-numeric:tabular-nums;}
#${ID} .dbn257-yesterday-change{font-size:13px;font-weight:800;line-height:1.4;color:#d3ddd8;font-variant-numeric:tabular-nums;}
#${ID} .dbn257-channel-yesterday[data-direction="up"] .dbn257-yesterday-change{color:#8ce2ad;}
#${ID} .dbn257-channel-yesterday[data-direction="down"] .dbn257-yesterday-change{color:#ff9ca1;}
#${ID} .dbn257-yesterday-note{font-size:10px;line-height:1.4;color:#bdd0c8;}
/* V259: compact, range-aware audience activity inside Channel History only. */
#${ID} .dbn259-channel-activity{box-sizing:border-box;margin:9px 0 0;padding:9px 10px;border:1px solid #436a60;border-radius:6px;background:linear-gradient(120deg,#192e2a,#132229 75%);min-width:0}
#${ID} .dbn259-activity-head{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:4px 10px;margin-bottom:6px}
#${ID} .dbn259-activity-title{font:800 10px/14px Arial,sans-serif;letter-spacing:.6px;text-transform:uppercase;color:#b0dbc6;min-width:0}
#${ID} .dbn259-activity-percent{font:800 17px/21px Arial,sans-serif;color:#9ce2b8;font-variant-numeric:tabular-nums;white-space:nowrap}
#${ID} .dbn259-activity-meter{display:flex;height:10px;overflow:hidden;border-radius:4px;background:#485155;outline:1px solid #638071;min-width:0;margin:0 0 8px}
#${ID} .dbn259-activity-segment{display:block;flex:0 0 auto;height:100%;width:0}
#${ID} .dbn259-activity-0{background:#71bd99}
#${ID} .dbn259-activity-1{background:#a56875}
#${ID} .dbn259-activity-2{background:#858d94}
#${ID} .dbn259-activity-legend{display:grid;gap:4px}
#${ID} .dbn259-activity-row{display:flex;align-items:center;gap:7px;min-width:0;font:11px/14px Arial,sans-serif;color:#d4e5e1}
#${ID} .dbn259-activity-swatch{width:9px;height:9px;flex:0 0 9px;border-radius:2px}
#${ID} .dbn259-activity-name{min-width:0;flex:1 1 auto}
#${ID} .dbn259-activity-duration{font-weight:800;font-variant-numeric:tabular-nums;white-space:nowrap;color:#edf9f3}
#${ID} .dbn259-activity-streak{display:flex;align-items:baseline;justify-content:space-between;gap:5px 10px;border-top:1px solid #456257;margin-top:8px;padding-top:7px}
#${ID} .dbn259-activity-streak-label{color:#a9c8bb;font:700 11px/15px Arial,sans-serif;min-width:0}
#${ID} .dbn259-activity-streak-value{color:#a5e3bd;font:800 17px/21px Arial,sans-serif;font-variant-numeric:tabular-nums;white-space:nowrap}
#${ID} .dbn259-activity-note{margin-top:3px;color:#b3cac2;font:10px/14px Arial,sans-serif;overflow-wrap:anywhere}
#${ID} .dbn259-channel-activity[data-state="collecting"] .dbn259-activity-percent,#${ID} .dbn259-channel-activity[data-state="unavailable"] .dbn259-activity-percent,#${ID} .dbn259-channel-activity[data-state="missing"] .dbn259-activity-percent{color:#c8d2d5}
#${ID} .dbn259-channel-activity[data-state="stale"] .dbn259-activity-note,#${ID} .dbn259-channel-activity[data-state="unavailable"] .dbn259-activity-note{color:#ffb9b9}
@media(max-width:480px){#${ID} .dbn259-channel-activity{padding:8px}#${ID} .dbn259-activity-percent,#${ID} .dbn259-activity-streak-value{font-size:15px}}
/* V260: comparison is opt-in and lives inside Channel History. */
#${ID} .dbn260-compare-toggle{box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;margin:8px 0 0;padding:8px 10px!important;border:1px solid #52666f!important;border-radius:5px!important;background:#1a2931!important;color:#cbe7f0!important;font:800 11px/15px Arial,sans-serif!important;text-align:left;cursor:pointer;text-shadow:none!important;box-shadow:none!important}
#${ID} .dbn260-compare-toggle:hover{background:#243c48!important}
#${ID} .dbn260-compare-toggle:focus-visible,#${ID} .dbn260-compare-select:focus-visible{outline:2px solid #a9e5f6!important;outline-offset:1px}
#${ID} .dbn260-compare-body[hidden],#${ID} .dbn260-compare-content[hidden]{display:none!important}
#${ID} .dbn260-compare-body{margin-top:5px;padding:9px;border:1px solid #496372;border-radius:6px;background:#13232c;min-width:0}
#${ID} .dbn260-compare-label{display:block;color:#b7d4df;font:700 11px/15px Arial,sans-serif;margin-bottom:4px}
#${ID} .dbn260-compare-select{box-sizing:border-box;width:100%;max-width:100%;min-width:0;margin:0!important;padding:5px 7px!important;height:32px!important;border:1px solid #4e7181!important;border-radius:4px!important;color:#edf8fd!important;background:#1b3542!important;font:13px/18px Arial,sans-serif!important;color-scheme:dark}
#${ID} .dbn260-compare-select option{background:#1b3542;color:#edf8fd}
#${ID} .dbn260-compare-content{min-width:0}
#${ID} .dbn260-compare-control{display:flex;justify-content:space-between;align-items:center;gap:5px 8px;flex-wrap:wrap;margin:9px 0 6px;color:#c4d7df;font:700 11px/15px Arial,sans-serif}
#${ID} .dbn260-compare-stats{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:6px;margin:0 0 9px}
#${ID} .dbn260-compare-card{min-width:0;padding:8px;border:1px solid #426273;border-left:3px solid #7de4ff;border-radius:5px;background:#182e39}
#${ID} .dbn260-compare-card-1{background:#2e2b23;border-color:#7c6849;border-left-color:#f5cc77}
#${ID} .dbn260-compare-name{min-height:30px;color:#dbf3fe;font:800 12px/15px Arial,sans-serif;overflow-wrap:anywhere}
#${ID} .dbn260-compare-name:before{content:"";display:inline-block;width:16px;margin:0 5px 3px 0;border-top:2px solid #7de4ff;vertical-align:middle}
#${ID} .dbn260-compare-card-1 .dbn260-compare-name{color:#fbe3ae}
#${ID} .dbn260-compare-card-1 .dbn260-compare-name:before{border-top:2px dashed #f5cc77}
#${ID} .dbn260-compare-avg{font:800 22px/25px Arial,sans-serif;color:#a6eaff;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
#${ID} .dbn260-compare-card-1 .dbn260-compare-avg{color:#f5cc77}
#${ID} .dbn260-compare-average-label,#${ID} .dbn260-compare-coverage{color:#beccd1;font:10px/14px Arial,sans-serif}
#${ID} .dbn260-compare-info{display:flex;flex-direction:column;gap:3px;margin:6px 0 5px;color:#d6e6ed;font:11px/14px Arial,sans-serif}
#${ID} .dbn260-compare-info>div{display:flex;justify-content:space-between;gap:5px;flex-wrap:wrap}
#${ID} .dbn260-compare-info b{font-variant-numeric:tabular-nums}
#${ID} .dbn260-compare-chart{display:grid;grid-template-columns:minmax(23px,max-content) minmax(0,1fr);grid-template-rows:clamp(135px,18vw,190px) minmax(16px,auto);gap:6px;min-width:0}
#${ID} .dbn260-compare-axis-y{position:relative;color:#b7d4df;font:10px/13px Arial,sans-serif;min-width:23px;font-variant-numeric:tabular-nums}
#${ID} .dbn260-compare-axis-y span{position:absolute;right:0;transform:translateY(-50%);white-space:nowrap}
#${ID} .dbn260-compare-plot{position:relative;min-width:0;background:#0d1a21;border-radius:4px}
#${ID} .dbn260-compare-plot svg{position:absolute;inset:0;width:100%;height:100%;display:block;overflow:visible}
#${ID} .dbn260-compare-axis-x{grid-column:2;display:flex;justify-content:space-between;gap:5px;color:#b7cdd5;font:10px/13px Arial,sans-serif}
#${ID} .dbn260-compare-axis-x span{min-width:0;overflow-wrap:anywhere}
#${ID} .dbn260-compare-axis-x span:last-child{text-align:right}
#${ID} .dbn260-compare-note{margin-top:5px;color:#bcd2da;font:10px/14px Arial,sans-serif;overflow-wrap:anywhere}
#${ID} .dbn260-compare-note[data-state="stale"],#${ID} .dbn260-compare-note[data-state="unavailable"]{color:#ffc0b7}
@media(max-width:480px){#${ID} .dbn260-compare-body{padding:7px}#${ID} .dbn260-compare-card{padding:6px}#${ID} .dbn260-compare-avg{font-size:18px}#${ID} .dbn260-compare-name{min-height:30px;font-size:11px}}
#${ID} .dbn241-channel-body[hidden]{display:none!important}
#${ID} .dbn241-channel-body{min-width:0;margin:5px 0 0;padding:12px;border:1px solid #426879;border-radius:7px;background:linear-gradient(120deg,#182c36,#101a20 70%);color:#edf9fc;box-shadow:inset 0 1px 0 #75c9e519}
#${ID} .dbn241-channel-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:5px 8px}
#${ID} .dbn241-channel-name{min-width:0;flex:1 1 120px;color:#d5f4ff;font:800 14px/19px Arial,sans-serif;overflow-wrap:anywhere}
#${ID} .dbn241-channel-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin:12px 0 10px}
#${ID} .dbn241-channel-stat{min-width:0;display:grid;align-content:center;gap:3px;padding:7px 9px;background:#0d1b22a8;border:1px solid #395563;border-radius:5px}
#${ID} .dbn241-channel-stat span:first-child{color:#b3c9d1;font:11px/14px Arial,sans-serif;white-space:normal}
#${ID} .dbn241-channel-stat span:last-child{color:#edfaff;font:800 20px/23px Arial,sans-serif;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
#${ID} .dbn241-channel-stat:first-child{background:linear-gradient(120deg,#1e4858,#15313d);border-color:#67b4ca}
#${ID} .dbn241-channel-stat:first-child span:last-child{color:#a8eeff;font-size:25px;line-height:27px}
#${ID} .dbn241-channel-stat:nth-child(2) span:last-child{color:#f2cd81}
#${ID} .dbn241-channel-stat [data-dir="up"]{color:#a1e5b4!important}
#${ID} .dbn241-channel-stat [data-dir="down"]{color:#ffadb1!important}
#${ID} .dbn241-channel-chart{display:grid;grid-template-columns:minmax(27px,max-content) minmax(0,1fr);grid-template-rows:clamp(144px,20vw,204px) minmax(15px,auto);gap:7px}
#${ID} .dbn241-channel-axis-y{position:relative;min-width:27px;color:#c5dbe2;font:11px/14px Arial,sans-serif;font-variant-numeric:tabular-nums}
#${ID} .dbn241-channel-axis-y span{position:absolute;right:0;transform:translateY(-50%);white-space:nowrap}
#${ID} .dbn241-channel-plot{position:relative;min-width:0;background:linear-gradient(180deg,#0b171f99,#0c202b88);border-radius:4px}
#${ID} .dbn241-channel-plot svg{position:absolute;inset:0;width:100%;height:100%;display:block;overflow:visible}
/* V258: stable, compact channel-chart inspection; no new directory panel. */
#${ID} .dbn241-channel-plot{cursor:crosshair;touch-action:pan-y pinch-zoom}
#${ID} .dbn241-channel-plot:focus-visible{outline:2px solid #9fd9ed;outline-offset:2px}
#${ID} .dbn241-channel-plot svg{pointer-events:none}
#${ID} .dbn258-channel-inspect{box-sizing:border-box;margin:4px 0 0 34px;padding:6px 9px;border:1px solid #395563;border-radius:5px;background:#15272f;height:53px;min-width:0;overflow:hidden}
#${ID} .dbn258-inspect-top{display:flex;align-items:baseline;justify-content:space-between;gap:6px 10px;font-variant-numeric:tabular-nums}
#${ID} .dbn258-inspect-time{color:#bcd2da;font:11px/16px Arial,sans-serif;min-width:0}
#${ID} .dbn258-inspect-value{color:#e7f7ff;font:800 15px/20px Arial,sans-serif;text-align:right;flex-shrink:0}
#${ID} .dbn258-inspect-note{color:#bcd2da;font:11px/15px Arial,sans-serif;overflow-wrap:anywhere}
#${ID} .dbn258-channel-inspect[data-kind="peak"],#${ID} .dbn258-channel-inspect[data-kind="both"]{border-color:#8a7448}
#${ID} .dbn258-channel-inspect[data-kind="peak"] .dbn258-inspect-note,#${ID} .dbn258-channel-inspect[data-kind="both"] .dbn258-inspect-note{color:#f5c968;font-weight:700}
#${ID} .dbn258-channel-inspect[data-kind="low"] .dbn258-inspect-note{color:#c9bcff;font-weight:700}
#${ID} .dbn258-channel-inspect[data-kind="gap"] .dbn258-inspect-value{color:#ffd4aa}
@media(max-width:480px){#${ID} .dbn258-channel-inspect{margin-left:0;height:64px;padding:6px 7px}#${ID} .dbn258-inspect-value{font-size:13px}#${ID} .dbn258-inspect-top{gap:4px}}
#${ID} .dbn241-channel-axis-x{grid-column:2;display:flex;justify-content:space-between;align-items:flex-start;gap:10px;color:#b7cdd5;font:11px/15px Arial,sans-serif;font-variant-numeric:tabular-nums}
#${ID} .dbn241-channel-axis-x span{min-width:0;overflow-wrap:anywhere}
#${ID} .dbn241-channel-axis-x span:last-child{text-align:right}
#${ID} .dbn241-channel-note{margin-top:8px;color:#bcd2da;font:11px/15px Arial,sans-serif;min-height:15px;overflow-wrap:anywhere}
#${ID} .dbn241-channel-note[data-state="unavailable"]{color:#ffb9b9}
@media(max-width:620px){#${ID} .dbn241-channel-body{padding:9px}#${ID} .dbn241-channel-stats{grid-template-columns:repeat(2,minmax(0,1fr));gap:5px}#${ID} .dbn241-channel-stat{padding:6px 8px}#${ID} .dbn241-channel-stat span:last-child{font-size:18px}#${ID} .dbn241-channel-stat:first-child span:last-child{font-size:22px}#${ID} .dbn241-channel-chart{grid-template-rows:145px minmax(15px,auto)}}
#${ID} .dbn241-range{display:inline-flex;flex-shrink:0;align-items:center;gap:2px;padding:2px;border:1px solid #426779;border-radius:4px;background:#142329}
#${ID} .dbn241-range button{border:0!important;border-radius:2px!important;background:transparent!important;color:#c5dae1!important;font:700 10px Arial,sans-serif!important;min-width:29px;padding:3px 5px!important;cursor:pointer;line-height:12px;text-shadow:none!important;box-shadow:none!important}
#${ID} .dbn241-range button[aria-pressed="true"]{background:#345968!important;color:#eefbff!important}
#${ID} .dbn241-range button:focus-visible{outline:2px solid #a9e5f6!important;outline-offset:1px}
/* V245 — daily featured channel, compact and static. */
#${ID} .dbn245-feature{box-sizing:border-box;display:grid;grid-template-columns:minmax(145px,max-content) minmax(0,1fr);align-items:center;gap:12px;padding:9px 14px;border-top:1px solid #705433;border-bottom:1px solid #4d3822;background:linear-gradient(110deg,#302117,#211917 54%,#181214);min-width:0}
#${ID} .dbn245-feature-label{display:flex;align-items:center;gap:6px;color:#f6d18a;font:900 11px/14px Arial,sans-serif;text-transform:uppercase;letter-spacing:.8px}
#${ID} .dbn245-feature-star{font:700 15px/14px Arial,sans-serif;color:#f5ce7b}
#${ID} .dbn245-feature-date{margin-top:3px;color:#d1b997;font:11px/15px Arial,sans-serif;white-space:normal}
#${ID} .dbn245-feature-link{box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;min-width:0;gap:12px;padding:8px 11px!important;border:1px solid #987344;border-radius:5px;background:linear-gradient(110deg,#49331d,#2b201a 65%,#251918);color:#fdf1da!important;text-decoration:none!important;text-shadow:none!important;animation:none!important;transition:none!important;transform:none!important;box-shadow:none!important}
#${ID} .dbn245-feature-link:hover,#${ID} .dbn245-feature-link:focus-visible{border-color:#f4d698;background:#553821!important;color:#fff5df!important}
#${ID} .dbn245-feature-link:focus-visible{outline:2px solid #fff0bf!important;outline-offset:2px!important}
#${ID} .dbn245-feature-info{min-width:0;flex:1 1 auto;display:grid;gap:3px}
#${ID} .dbn245-feature-name{font:900 16px/20px Arial,sans-serif;color:#ffe0a3;overflow-wrap:anywhere}
#${ID} .dbn245-feature-program{font:11px/15px Arial,sans-serif;color:#e2cfc2;white-space:normal;overflow-wrap:anywhere;min-width:0}
#${ID} .dbn245-feature-program[data-reported="true"]{color:#f5e9d9}
#${ID} .dbn245-feature-meta{display:flex;align-items:center;justify-content:flex-end;gap:9px;flex:0 0 auto;max-width:100%}
#${ID} .dbn245-feature-count{color:#dbc6b2;font:800 11px/14px Arial,sans-serif;white-space:nowrap;border:1px solid #776151;background:#2e2520;padding:4px 6px;border-radius:4px}
#${ID} .dbn245-feature-count[data-state="active"]{color:#baf2c7;border-color:#5c9069;background:#223729}
#${ID} .dbn245-feature-count[data-state="inactive"]{color:#c5c7c5;background:#2e3030;border-color:#626766}
#${ID} .dbn245-feature-action{font:800 11px/15px Arial,sans-serif;color:#ffdfa2;white-space:nowrap}
#${ID} .dbn245-feature-link[aria-current="page"] .dbn245-feature-action{color:#e5c99a}
@media(max-width:760px){
    #${ID} .dbn245-feature{grid-template-columns:minmax(0,1fr);gap:6px;padding:9px 11px}
    #${ID} .dbn245-feature-date{margin-top:2px;font-size:10px}
    #${ID} .dbn245-feature-link{gap:7px;flex-wrap:wrap}
    #${ID} .dbn245-feature-info{flex:1 1 180px}
    #${ID} .dbn245-feature-meta{margin-left:auto;gap:6px}
    #${ID} .dbn245-feature-name{font-size:15px;line-height:18px}
}
`;
    function el(tag, className, text, parent) {
        var node = document.createElement(tag);
        if (className) node.className = className;
        if (text) node.textContent = text;
        if (parent) parent.appendChild(node);
        return node;
    }
    function svgElement(tag,parent,attributes){
        var node=typeof document.createElementNS==='function'?document.createElementNS('http://www.w3.org/2000/svg',tag):document.createElement(tag);
        Object.keys(attributes||{}).forEach(function(k){node.setAttribute(k,attributes[k]);});
        parent.appendChild(node);return node;
    }
    // Optional per-channel history. Never request another room, or fetch while closed.
    var CHANNEL_HISTORY_URL=SHARED_URL.replace(/\/history$/,'/channel-history');
    var CHANNEL_HISTORY_POLL=360000,CHANNEL_HISTORY_STALE=480000;
    var channelWindow=3600000,channelView={room:null,open:false,data:null,busy:false,retryAt:0,error:null,revision:0,controller:null},channelLastRenderKey=null;
    // V251: optional, shared public title reports piggyback on the open
    // channel-history request. An older Worker still supplies audience charts.
    var RECENT_PROGRAM_KEEP=7*86400000,RECENT_PROGRAM_FRESH=180000,RECENT_PROGRAM_MANUAL=60000;
    // Public directory reports expose titles, not clip duration or playlist overrides.
    // Match explicit advertising labels (including the shuffle's common misspellings).
    // Do not treat "commercial-free"/"no commercials" as an advertising label.
    function isHistoryCommercial(room,title){
      if(room==="nothing-but-commercials"||historyProgramKey(title)===historyProgramKey("1961 Plymouth Valiant - Featuring Art Gilmore"))return true;
      const text=String(title||"").normalize("NFKC")
        .replace(/\b(?:no|without)\s+(?:commercials?|advertisements?|ad\s+breaks?)\b/gi," ")
        .replace(/\bcommercial[\s\u2010-\u2015-]+free\b/gi," ");
      return /\b(?:commercials?|commericals?|comercials?|advertisements?|ad[\s\u2010-\u2015-]+(?:breaks?|spots?)|tv[\s\u2010-\u2015-]+ads?)\b/i.test(text);
    }
    function historyProgramKey(title){
        return String(title||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase()
            .replace(/&/g,' and ').replace(/[^\p{L}\p{N}]+/gu,' ').replace(/\s+/g,' ').trim()
            ||String(title||'').normalize('NFKC').toLowerCase().trim();
    }
    // The current room's visible playlist is the best available source of
    // real media lengths. Reuse the shuffle's saved cutoff and manual overrides.
    // No room joins, outgoing socket events, or new HTTP requests.
    function historyPlaylistEvidence(state,archive,now){
        var queue=document.getElementById('queue'),name=string(window.CHANNEL&&window.CHANNEL.name);
        var cache=state.historyEvidence;
        if(cache&&cache.queue===queue&&cache.archive===archive&&cache.statsAt===lastStatsAt&&cache.name===name&&now-cache.at<30000)return cache;
        var cutoff=300,overrides={};
        if(name&&name.toLowerCase()===state.room){
            var canonical=name.toLowerCase()==='classic-tv'?'Classic-TV':name;
            var raw=readShared('dbnBroadcastShuffleCommercialMinutesV242:'+canonical),mins=Number(raw);
            if(raw!==null&&Number.isInteger(mins)&&mins>=1&&mins<=30)cutoff=mins*60;
            try{var saved=JSON.parse(readShared('dbnBroadcastShuffleOverridesV1:'+name)||'{}');if(saved&&typeof saved==='object'&&!Array.isArray(saved))overrides=saved;}catch(_){}
        }
        var evidence=new Map(),wanted=new Set(archive?archive.entries.map(function(e){return historyProgramKey(e.title);}):[]);
        if(queue&&name.toLowerCase()===state.room&&wanted.size){
            for(var row=queue.firstElementChild;row;row=row.nextElementSibling){
                if(!row.matches('li.queue_entry'))continue;
                var item=fromRow(row);
                if(!item||!item.title)continue;
                var key=historyProgramKey(item.title);
                if(!wanted.has(key))continue;
                var id=item.type&&item.id?item.type+':'+item.id:item.title.toLowerCase()+'|'+String(item.overrideDuration);
                var override=Object.prototype.hasOwnProperty.call(overrides,id)?overrides[id]:null;
                var flag=override==='commercial'?1:override==='program'?2:item.length===null||item.length<=0?4:item.length<cutoff?1:2;
                evidence.set(key,(evidence.get(key)||0)|flag);
            }
        }
        state.historyEvidence={queue:queue,archive:archive,statsAt:lastStatsAt,name:name,at:now,cutoff:cutoff,evidence:evidence};
        return state.historyEvidence;
    }
    // V261: optional audience aggregate extension; malformed stats never
    // invalidate the already-supported title history.
    function decodeProgramAudience(payload,at,entries){
        if(payload===undefined)return {status:'unsupported',metrics:new Map()};
        var metrics=new Map(),max=2176782335,maxReadings=Math.floor(Number.MAX_SAFE_INTEGER/max);
        if(!payload||payload.version!==1||!Array.isArray(payload.entries)||payload.entries.length>15)return {status:'unavailable',metrics:metrics};
        for(var i=0;i<payload.entries.length;i++){
            var m=payload.entries[i];
            if(at===null||!Array.isArray(m)||m.length!==5||!Number.isSafeInteger(m[0])||m[0]<0||m[0]>at||metrics.has(m[0])||
               !Number.isSafeInteger(m[1])||m[1]<1||m[1]>maxReadings||!Number.isSafeInteger(m[2])||m[2]<0||
               !Number.isSafeInteger(m[3])||m[3]<0||m[3]>max||m[2]<m[3]||m[2]>m[3]*m[1]||
               !Number.isSafeInteger(m[4])||m[4]<0||m[4]>m[0])return {status:'unavailable',metrics:new Map()};
            metrics.set(m[0],{readings:m[1],sum:m[2],peak:m[3],lastMeasuredAt:m[4]});
        }
        // Match exact last-seen timestamps within the same channel archive.
        // Entries filtered by title or local playlist evidence are never shown.
        entries.forEach(function(e){e.audience=metrics.get(e.at)||null;});
        return {status:'ready',metrics:metrics};
    }
    function mergeProgramAudience(a,b){
        if(!a)return b||null;if(!b)return a;
        var n=a.readings+b.readings,sum=a.sum+b.sum;
        if(!Number.isSafeInteger(n)||!Number.isSafeInteger(sum))return a;
        return {readings:n,sum:sum,peak:Math.max(a.peak,b.peak),lastMeasuredAt:Math.max(a.lastMeasuredAt,b.lastMeasuredAt)};
    }
    function makeProgramAudience(info){
        var box=el('div','dbn261-program-audience','',info);box.hidden=true;
        var line=el('div','dbn261-program-audience-line','',box);
        var avg=el('span','dbn261-program-avg','Awaiting audience readings',line);
        var peak=el('span','dbn261-program-peak','',line);
        var samples=el('span','dbn261-program-samples','',line);
        var bar=el('div','dbn261-program-meter','',box);bar.hidden=true;
        var fill=el('span','dbn261-program-meter-fill','',bar);
        bar.setAttribute('role','img');
        return {box:box,avg:avg,peak:peak,samples:samples,bar:bar,fill:fill};
    }
    function renderProgramAudience(row,entry,archive,highestPeak){
        var field=row.audience,show=!!(archive&&archive.audienceStatus==='ready');
        setHidden(field.box,!show);
        if(!show)return;
        var m=entry.audience;
        if(!m){
            set(field.avg,'Awaiting audience readings');set(field.peak,'');set(field.samples,'');
            setHidden(field.bar,true);setAttr(field.box,'data-state','pending');
            setAttr(field.box,'title','No matching title and viewer-count observation has been collected since the update.');
            return;
        }
        var average=m.sum/m.readings;
        var avgText=average>0&&average<0.05?'<0.1':average.toLocaleString(undefined,{maximumFractionDigits:1});
        set(field.avg,'Avg '+avgText+' viewers');set(field.peak,'Peak '+fmtNum.format(m.peak));
        set(field.samples,fmtNum.format(m.readings)+(m.readings===1?' reading':' readings'));
        setHidden(field.bar,false);setAttr(field.box,'data-state','ready');
        setAttr(field.fill,'style','width:'+(highestPeak>0?(100*average/highestPeak).toFixed(6):0)+'%');
        setAttr(field.bar,'aria-label','Average '+avgText+' reported viewers; peak '+fmtNum.format(m.peak)+'; bar scaled to highest observed peak among displayed programs ('+fmtNum.format(highestPeak)+').');
        setAttr(field.box,'title','Based on '+m.readings+' matching title and viewer-count minute reports since audience measurement began. Latest measured '+new Date(m.lastMeasuredAt).toLocaleString()+'. May cover only part of the program; missing counts are never filled in and existing commercial filters apply.');
    }
    function visibleRecentPrograms(state,archive,now){
        if(!archive)return {entries:[],filtered:0};
        var local=historyPlaylistEvidence(state,archive,now),entries=[],lastKey=null,filtered=0;
        for(var i=0;i<archive.entries.length;i++){
            var entry=archive.entries[i],key=historyProgramKey(entry.title);
            if(now-entry.at>=RECENT_PROGRAM_KEEP)continue;
            var mask=local.evidence.get(key)||0;
            // Use the observed run only when we have no conflicting actual
            // playlist evidence. Bound is not a true media length.
            var shortReport=(mask===0||mask===4)&&Number.isSafeInteger(entry.bound)&&entry.bound<Math.min(300000,local.cutoff*1000);
            if(isHistoryCommercial(state.room,entry.title)||mask===1||shortReport){filtered++;continue;}
            if(key===lastKey){
                var prior=entries[entries.length-1];
                if(prior.audience||entry.audience)entries[entries.length-1]=Object.assign({},prior,{audience:mergeProgramAudience(prior.audience,entry.audience)});
                continue;
            }
            entries.push(entry);lastKey=key;
        }
        return {entries:entries.slice(0,5),filtered:filtered};
    }
    function decodeRecentProgramEntries(raw,limit,at,room,withBounds){
        if(!Array.isArray(raw)||raw.length>limit)return null;
        var prev=at+1,entries=[],lastKey=null;
        for(var i=0;i<raw.length;i++){
            var p=raw[i];
            if(!Array.isArray(p)||p.length!==(withBounds?3:2)||typeof p[0]!=='string'||!p[0]||p[0].length>4096||p[0].trim()!==p[0]||
               /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(p[0])||!Number.isSafeInteger(p[1])||p[1]<0||p[1]>=prev||at-p[1]>=RECENT_PROGRAM_KEEP||
               (withBounds&&p[2]!==null&&(!Number.isSafeInteger(p[2])||p[2]<=0||p[2]>=300000)))return null;
            prev=p[1];
            if(isHistoryCommercial(room,p[0]))continue;
            var key=historyProgramKey(p[0]);
            if(key===lastKey)continue;
            entries.push({title:p[0],at:p[1],bound:withBounds?p[2]:null});lastKey=key;
        }
        return entries;
    }
    function decodeRecentPrograms(payload,now,room){
        if(!payload||payload.version!==1||!Array.isArray(payload.entries)||payload.entries.length>5)return null;
        var at=payload.at;
        if(at===null)return payload.entries.length?null:{at:null,entries:[],audienceStatus:decodeProgramAudience(payload.performance,null,[]).status};
        if(!Number.isSafeInteger(at)||at<0||at>now+60000)return null;
        var legacy=decodeRecentProgramEntries(payload.entries,5,at,room,false);
        if(!legacy)return null;
        var candidates=decodeRecentProgramEntries(payload.candidates,15,at,room,true);
        var entries=candidates||legacy,performance=decodeProgramAudience(payload.performance,at,entries);
        return {at:at,entries:entries,audienceStatus:performance.status};
    }
    function makeRecentPrograms(parent){
        var section=el('section','dbn251-program-history','',parent);
        section.setAttribute('aria-label','Recently reported programs');
        var head=el('div','dbn251-program-head','',section);
        el('span','dbn251-program-heading','Recently aired',head);
        fields.programRefresh=el('button','dbn251-program-refresh','Refresh',head);
        fields.programRefresh.setAttribute('type','button');
        fields.programRefresh.setAttribute('title','Refresh shared channel history and recent program reports (available once per minute).');
        fields.programRefresh.onclick=function(){
            var state=channelView,now=Date.now();
            if(!state.open||!state.room||state.busy||now-(state.lastRequestAt||0)<RECENT_PROGRAM_MANUAL)return;
            state.retryAt=0;tick();
        };
        var rows=el('div','dbn251-program-rows','',section);
        fields.programRows=Array.from({length:5},function(){
            var row=el('div','dbn251-program-row','',rows);
            var info=el('div','dbn251-program-info','',row);
            var label=el('span','dbn251-program-label','',info);
            var title=el('span','dbn251-program-title','',info);
            var audience=makeProgramAudience(info);
            var time=el('span','dbn251-program-time','',row);
            row.hidden=true;return {row:row,label:label,title:title,time:time,audience:audience};
        });
        fields.programNote=el('div','dbn251-program-note','Open channel history to load shared program reports.',section);
        fields.programNote.setAttribute('role','status');
    }
    function recentProgramAge(at,now){
        var minutes=Math.max(0,Math.floor((now-at)/60000));
        if(minutes<1)return 'just now';
        if(minutes<60)return minutes+'m ago';
        if(minutes<1440)return Math.floor(minutes/60)+'h '+minutes%60+'m ago';
        return Math.floor(minutes/1440)+'d ago';
    }
    function renderRecentPrograms(state,now){
        if(!fields.programRows)return null;
        var archive=state.data&&state.data.recentPrograms;
        var selection=visibleRecentPrograms(state,archive,now),entries=selection.entries;
        var fresh=!!(archive&&archive.at!==null&&now-archive.at<RECENT_PROGRAM_FRESH&&now>=archive.at);
        var current=!!(fresh&&entries.length&&entries[0].at===archive.at);
        var canRefresh=!state.busy&&now-(state.lastRequestAt||0)>=RECENT_PROGRAM_MANUAL;
        if(fields.programRefresh.disabled!==!canRefresh)fields.programRefresh.disabled=!canRefresh;
        set(fields.programRefresh,state.busy?'Refreshing…':'Refresh');
        var highestPeak=entries.reduce(function(max,e){return Math.max(max,e.audience?e.audience.peak:0);},0);
        fields.programRows.forEach(function(row,i){
            var entry=entries[i];
            setHidden(row.row,!entry);
            if(!entry)return;
            var live=i===0&&current;
            setAttr(row.row,'data-current',String(live));
            set(row.label,live?'Now playing · reported':i===0?'Latest reported':'Previously reported');
            set(row.title,entry.title);
            setAttr(row.title,'title',entry.title);
            set(row.time,'Seen '+recentProgramAge(entry.at,now));
            setAttr(row.time,'title','Last observed in public directory: '+new Date(entry.at).toLocaleString());
            renderProgramAudience(row,entry,archive,highestPeak);
        });
        var note;
        if(!archive)note=state.busy?'Loading shared program history…':state.error?'Program history unavailable · refresh or check Worker deployment.':'Program history requires Worker V1.6.';
        else if(state.room==='nothing-but-commercials')note='Commercial-only channel · ads are excluded from Recently Aired.';
        else if(!entries.length)note=archive.at===null?'Building shared program history · waiting for the first sample.':'No non-commercial program titles reported for this channel in the last 7 days.';
        else {
            note=(current?'Last 5 program reports':'Last 5 program reports · current program not confirmed')+' · ads filtered by titles, playlist duration and short reports · last seen, not playback start';
            if(state.error)note+=' · refresh unavailable';
            else if(!fresh)note+=' · use Refresh for newer reports';
            else if(entries.length<5)note+=' · building history';
        }
        if(archive&&entries.length){
            if(archive.audienceStatus==='ready')note+=' · Avg/peak from matching title + viewer-count reports since measurement began; may be partial';
            else if(archive.audienceStatus==='unavailable')note+=' · Audience statistics temporarily unavailable';
        }
        set(fields.programNote,note);
        return {at:archive?archive.at:null,entries:entries.length,currentReported:current,available:!!archive,filtered:selection.filtered,audienceStatus:archive?archive.audienceStatus:'unavailable',audienceRows:entries.filter(function(e){return !!e.audience;}).length};
    }

    // V257: optional, bounded older samples; keep the 24h chart unchanged.
    function decodeChannelYesterday(payload,now,chartSamples){
        var p=payload.comparison;
        if(p===undefined)return {status:'unsupported',samples:chartSamples};
        if(!p||p.version!==1||!Number.isSafeInteger(p.at)||p.at<0||p.at%60000||p.at>now+60000||
            !Array.isArray(p.samples)||p.samples.length>65)return {status:'unavailable',samples:chartSamples};
        var older=[],prior=-1,cutoff=p.at-1439*60000;
        if(chartSamples.length&&chartSamples[0].at<cutoff||chartSamples.length&&chartSamples[chartSamples.length-1].at>p.at)
            return {status:'unavailable',samples:chartSamples};
        for(var i=0;i<p.samples.length;i++){
            var r=p.samples[i];
            if(!Array.isArray(r)||r.length!==2||!Number.isSafeInteger(r[0])||r[0]<0||r[0]%60000||r[0]<=prior||
                r[0]<p.at-1504*60000||r[0]>=cutoff||!Number.isSafeInteger(r[1])||r[1]<0||r[1]>2176782335)
                return {status:'unavailable',samples:chartSamples};
            prior=r[0];older.push({at:r[0],count:r[1]});
        }
        return {status:'ready',samples:older.concat(chartSamples)};
    }
    function channelYesterdayComparison(network,state){
        var r=network.currentRank;
        var result={status:'current-unavailable',available:false,current:null,previous:null,currentAt:null,targetAt:null,baselineAt:null,delta:null,percent:null,source:null};
        if(!network.available||network.stale||networkError||!r||!Number.isSafeInteger(network.at))return result;
        if(!Number.isSafeInteger(r.count)||r.count<0){result.status='current-unreported';return result;}
        result.current=r.count;result.currentAt=network.at;
        var target=sameTimeYesterdayTarget(network.at);
        if(!target){result.status='clock-time-unavailable';return result;}
        result.targetAt=target.at;
        if(!state.data){result.status=state.error?'history-unavailable':'collecting';return result;}
        var comparison=state.data.comparison||{status:'unsupported',samples:state.data.samples};
        var reading=nearestYesterdayReading(comparison.samples,target,'count');
        if(!reading){
            if(comparison.status==='unsupported')result.status='worker-update';
            else if(comparison.status==='unavailable')result.status='history-unavailable';
            else result.status=comparison.samples.length&&comparison.samples[0].at<=target.at+YESTERDAY_TOLERANCE?'missing-reading':'collecting';
            return result;
        }
        result.available=true;result.status='ready';result.source='shared';result.previous=reading.count;result.baselineAt=reading.at;
        result.delta=r.count-reading.count;result.percent=reading.count>0?result.delta/reading.count*100:null;
        return result;
    }
    function makeChannelYesterday(parent){
        var box=el('div','dbn257-channel-yesterday','',parent);
        var top=el('div','dbn257-yesterday-top','',box);
        el('div','dbn257-yesterday-label','Same time yesterday',top);
        fields.channelYesterdayCurrent=el('div','dbn257-yesterday-current','—',top);
        fields.channelYesterdayChange=el('div','dbn257-yesterday-change','Waiting for shared history',box);
        fields.channelYesterdayNote=el('div','dbn257-yesterday-note','Pacific time · Shared',box);
        fields.channelYesterdayBox=box;
        box.setAttribute('aria-label','Same-time-yesterday channel audience comparison');
    }
    function renderChannelYesterday(network,state){
        var v=channelYesterdayComparison(network,state),direction='pending',change,note,tip;
        if(v.available){
            direction=v.delta>0?'up':v.delta<0?'down':'same';
            var unit=Math.abs(v.delta)===1?' viewer':' viewers';
            change=(direction==='up'?'▲ +'+fmtNum.format(v.delta)+unit:direction==='down'?'▼ −'+fmtNum.format(-v.delta)+unit:'— No change')+yesterdayPercent(v.percent);
            note='Yesterday: '+fmtNum.format(v.previous)+' connected · '+yesterdayTime(v.baselineAt)+' · Shared';
            tip='Current public directory at '+yesterdayTime(v.currentAt)+': '+fmtNum.format(v.current)+' connections. Compared with the closest confirmed shared channel reading within 90 seconds of '+yesterdayTime(v.targetAt)+'. '+(v.percent===null?'Percentage unavailable because yesterday was zero.':'Percentage uses yesterday’s count as the denominator.');
        }else{
            change=v.status==='current-unavailable'?'Waiting for fresh viewer counts':v.status==='current-unreported'?'Current viewers not reported':v.status==='worker-update'?'Worker update needed for full comparison':v.status==='history-unavailable'?'Shared history unavailable':v.status==='missing-reading'?'No nearby reading yesterday':v.status==='clock-time-unavailable'?'Matching clock time unavailable':'Collecting shared history';
            note='Compared at the same Pacific clock time · Shared';
            tip=v.targetAt!==null?'No eligible reading shown for '+yesterdayTime(v.targetAt)+'. No estimate is used.':'A fresh reported current count and a confirmed prior-day reading are required.';
        }
        set(fields.channelYesterdayCurrent,v.current===null?'—':fmtNum.format(v.current)+' connected');
        set(fields.channelYesterdayChange,change);set(fields.channelYesterdayNote,note);
        setAttr(fields.channelYesterdayBox,'data-direction',direction);setAttr(fields.channelYesterdayBox,'title',tip);
        return v;
    }
    function decodeChannelHistory(payload,room,now){
        if(!payload||payload.schemaVersion!==1||payload.rosterId!==SHARED_ROSTER_ID||payload.room!==room||
           payload.sampleIntervalMs!==60000||!Array.isArray(payload.samples)||payload.samples.length>1440)throw Error('Unexpected channel history response');
        var at=payload.lastAt;
        if(at===null){if(payload.samples.length)throw Error('Invalid empty channel history');return {lastAt:null,samples:[],comparison:decodeChannelYesterday(payload,now,[]),recentPrograms:decodeRecentPrograms(payload.recentPrograms,now,room)};}
        if(!Number.isSafeInteger(at)||at<0||at%60000||at>now+60000)throw Error('Invalid channel history timestamp');
        var prior=-1,samples=payload.samples.map(function(p){
            if(!Array.isArray(p)||p.length!==2||!Number.isSafeInteger(p[0])||p[0]<0||p[0]%60000||p[0]<=prior||p[0]>at||at-p[0]>=86400000||
               !Number.isSafeInteger(p[1])||p[1]<0||p[1]>2176782335)throw Error('Invalid channel history reading');
            prior=p[0];return {at:p[0],count:p[1]};
        });
        return {lastAt:at,samples:samples,comparison:decodeChannelYesterday(payload,now,samples),recentPrograms:decodeRecentPrograms(payload.recentPrograms,now,room)};
    }
    // V258: inspect exact minute slots, including gaps; never interpolate viewers.
    var channelInspectionModel=null,channelInspectionAt=null,channelInspectionMode=null,channelInspectionTouch=null;
    function channelInspectionTime(at){
        return new Date(at).toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',hour12:true,timeZoneName:'short'});
    }
    function channelInspectionX(model,at){
        return 5+470*(at-model.start)/Math.max(60000,model.end-model.start);
    }
    function channelInspectionDot(model,point){
        if(!model||!point)return '';
        var x=channelInspectionX(model,point.at),y=150-140*point.count/model.max;
        return 'M'+x.toFixed(2)+' '+y.toFixed(2)+' h0.01';
    }
    function channelInspectionReset(){
        channelInspectionAt=null;channelInspectionMode=null;channelInspectionTouch=null;
        if(!fields||!fields.channelInspectReadout)return;
        setAttr(fields.channelInspectGuide,'d','');setAttr(fields.channelInspectDot,'d','');
        set(fields.channelInspectTime,'Inspect a reading');
        set(fields.channelInspectValue,channelInspectionModel&&channelInspectionModel.samples?'Hover or tap':'No readings');
        set(fields.channelInspectNote,'Gold = peak · Violet = low');
        setAttr(fields.channelInspectReadout,'data-kind','idle');
    }
    function channelInspectionShow(at,mode){
        var model=channelInspectionModel;
        if(!model||!model.samples||!Number.isSafeInteger(at)||at<model.start||at>model.end||at%60000!==0)return false;
        var count=model.readingByMinute.get(at);
        var present=count!==undefined,peak=present&&count===model.peak,low=present&&count===model.low;
        var kind=!present?'gap':peak&&low?'both':peak?'peak':low?'low':'recorded';
        var note=!present?'No minute reading · not zero':peak&&low?'Peak and low in this range':peak?'Peak audience in this range':low?'Lowest audience in this range':'Recorded minute reading';
        if(present&&count===0)note+=' · 0 reported';
        channelInspectionAt=at;channelInspectionMode=mode;
        set(fields.channelInspectTime,channelInspectionTime(at));
        set(fields.channelInspectValue,present?fmtNum.format(count)+(count===1?' viewer':' viewers'):'No reading');
        set(fields.channelInspectNote,note);
        setAttr(fields.channelInspectReadout,'data-kind',kind);
        setAttr(fields.channelInspectGuide,'d','M'+channelInspectionX(model,at).toFixed(2)+' 10 V150');
        setAttr(fields.channelInspectDot,'d',present?channelInspectionDot(model,{at:at,count:count}):'');
        return true;
    }
    function channelInspectionFromPointer(plot,e,mode){
        var model=channelInspectionModel;
        if(!model||!model.samples||typeof plot.getBoundingClientRect!=='function'||!Number.isFinite(e.clientX))return;
        var rect=plot.getBoundingClientRect();
        if(!Number.isFinite(rect.width)||rect.width<=0)return;
        var x=(e.clientX-rect.left)*480/rect.width;
        var fraction=Math.max(0,Math.min(1,(x-5)/470));
        var at=Math.round((model.start+fraction*(model.end-model.start))/60000)*60000;
        at=Math.max(model.start,Math.min(model.end,at));
        if(mode==='pinned'&&channelInspectionMode==='pinned'&&channelInspectionAt===at){channelInspectionReset();return;}
        channelInspectionShow(at,mode);
    }
    function updateChannelInspection(model){
        var usable=model&&model.samples?model:null;
        channelInspectionModel=usable;
        var peak=usable?usable.peakPoint:null,low=usable?usable.lowPoint:null;
        setAttr(fields.channelInspectPeak,'d',channelInspectionDot(usable,peak));
        // A flat series has one shared extreme, not two stacked markers.
        setAttr(fields.channelInspectLow,'d',peak&&low&&peak.count!==low.count?channelInspectionDot(usable,low):'');
        setAttr(fields.channelHistoryStats[1],'title',peak?'Peak of this time range: '+fmtNum.format(peak.count)+' reported viewers at '+channelInspectionTime(peak.at)+'. Gold marks the latest tied peak.':'No recorded peak for this range.');
        if(channelInspectionAt===null||!channelInspectionShow(channelInspectionAt,channelInspectionMode))channelInspectionReset();
    }
    function makeChannelInspection(plot,body){
        var svg=fields.channelHistorySvg;
        // Round-capped paths retain a constant visual size even when the SVG
        // stretches differently on a mobile screen or a wide desktop.
        fields.channelInspectPeak=svgElement('path',svg,{d:'',fill:'none',stroke:'#f5c968','stroke-width':'9','stroke-linecap':'round','vector-effect':'non-scaling-stroke','aria-hidden':'true'});
        fields.channelInspectLow=svgElement('path',svg,{d:'',fill:'none',stroke:'#b9a6f5','stroke-width':'9','stroke-linecap':'round','vector-effect':'non-scaling-stroke','aria-hidden':'true'});
        fields.channelInspectGuide=svgElement('path',svg,{d:'',fill:'none',stroke:'#d0edf5','stroke-width':'1.2','stroke-dasharray':'3 3','vector-effect':'non-scaling-stroke','aria-hidden':'true'});
        fields.channelInspectDot=svgElement('path',svg,{d:'',fill:'none',stroke:'#fff','stroke-width':'6','stroke-linecap':'round','vector-effect':'non-scaling-stroke','aria-hidden':'true'});
        var readout=el('div','dbn258-channel-inspect','',body);
        readout.id=ID+'-channel-inspect';
        fields.channelInspectReadout=readout;
        var top=el('div','dbn258-inspect-top','',readout);
        fields.channelInspectTime=el('span','dbn258-inspect-time','Inspect a reading',top);
        fields.channelInspectValue=el('span','dbn258-inspect-value','Hover or tap',top);
        fields.channelInspectNote=el('div','dbn258-inspect-note','Gold = peak · Violet = low',readout);
        // Readouts stay in a fixed area under the chart; selection never moves
        // adjacent cards. Keyboard users can inspect every minute, including gaps.
        readout.setAttribute('role','status');readout.setAttribute('aria-live','polite');
        plot.setAttribute('tabindex','0');plot.setAttribute('role','group');
        plot.setAttribute('aria-label','Inspect channel history; hover or tap, or use arrow keys to move by minute, Home, End and Escape.');
        plot.setAttribute('aria-describedby',readout.id);
        plot.onpointermove=function(e){
            if(e.pointerType==='touch'){
                var t=channelInspectionTouch;
                if(t&&t.id===e.pointerId&&(Math.abs(e.clientX-t.x)>10||Math.abs(e.clientY-t.y)>10))t.moved=true;
                return;
            }
            channelInspectionFromPointer(plot,e,'hover');
        };
        plot.onpointerleave=function(e){if(e.pointerType!=='touch'&&channelInspectionMode==='hover')channelInspectionReset();};
        plot.onpointerdown=function(e){
            if(e.pointerType==='touch')channelInspectionTouch={id:e.pointerId,x:e.clientX,y:e.clientY,moved:false};
        };
        plot.onpointerup=function(e){
            if(e.pointerType==='touch'){
                var t=channelInspectionTouch;channelInspectionTouch=null;
                if(t&&t.id===e.pointerId&&!t.moved&&Math.abs(e.clientX-t.x)<=10&&Math.abs(e.clientY-t.y)<=10)channelInspectionFromPointer(plot,e,'pinned');
            }else channelInspectionFromPointer(plot,e,'hover');
        };
        plot.onpointercancel=function(){channelInspectionTouch=null;};
        plot.onfocus=function(){
            if(!channelInspectionTouch&&channelInspectionAt===null&&channelInspectionModel)channelInspectionShow(channelInspectionModel.latestAt,'keyboard');
        };
        plot.onblur=function(){if(channelInspectionMode==='keyboard')channelInspectionReset();};
        plot.onkeydown=function(e){
            if(e.key==='Escape'){if(channelInspectionAt!==null){channelInspectionReset();e.preventDefault();}return;}
            var model=channelInspectionModel;
            if(!model||!model.samples)return;
            var at=channelInspectionAt===null?model.latestAt:channelInspectionAt,step=e.shiftKey?600000:60000;
            if(e.key==='ArrowLeft')at-=step;
            else if(e.key==='ArrowRight')at+=step;
            else if(e.key==='Home')at=model.start;
            else if(e.key==='End')at=model.end;
            else return;
            at=Math.max(model.start,Math.min(model.end,at));
            channelInspectionShow(at,'keyboard');e.preventDefault();
        };
    }
    // V259: account for EVERY minute in the selected historical window.
    // The archive timestamps are minute buckets; this is observed audience
    // activity, not a guarantee of continuous viewer presence or stream uptime.
    function channelActivityModel(data,range){
        var expected=range/60000;
        var result={rangeMs:range,expectedMinutes:expected,startAt:null,endAt:null,activeMinutes:null,zeroMinutes:null,missingMinutes:null,
            confirmedMinutes:null,activePercent:null,streakMinutes:null,streakLowerBound:false,streakEndReason:'unavailable'};
        if(!Number.isSafeInteger(expected)||expected<=0||!data||!Number.isSafeInteger(data.lastAt))return result;
        var end=data.lastAt,start=end-range+60000,readings=new Map();
        result.startAt=start;result.endAt=end;
        // Only canonical chart samples, never the optional prior-day comparison tail.
        data.samples.forEach(function(p){
            if(p.at>=start&&p.at<=end&&p.at%60000===0&&Number.isSafeInteger(p.count)&&p.count>=0)readings.set(p.at,p.count);
        });
        var active=0,zero=0;
        readings.forEach(function(count){if(count>0)active++;else zero++;});
        result.activeMinutes=active;result.zeroMinutes=zero;result.confirmedMinutes=active+zero;result.missingMinutes=expected-active-zero;
        result.activePercent=result.confirmedMinutes?100*active/expected:null;
        var last=readings.get(end);
        if(last===undefined){result.streakEndReason='latest-missing';return result;}
        if(last===0){result.streakMinutes=0;result.streakEndReason='latest-zero';return result;}
        var streak=0,at=end;
        while(at>=start&&readings.get(at)>0){streak++;at-=60000;}
        result.streakMinutes=streak;
        // A zero bounds the start. A missing minute/left edge does not.
        result.streakEndReason=at<start?'window-edge':readings.get(at)===0?'previous-zero':'previous-missing';
        result.streakLowerBound=result.streakEndReason!=='previous-zero';
        return result;
    }
    function channelActivityDuration(n){
        if(n===null)return '—';
        var hours=Math.floor(n/60),minutes=n%60;
        return hours?hours+'h'+(minutes?' '+minutes+'m':''):minutes+'m';
    }
    function makeChannelActivity(parent){
        var box=el('div','dbn259-channel-activity','',parent);
        fields.channelActivityBox=box;
        var head=el('div','dbn259-activity-head','',box);
        fields.channelActivityLabel=el('div','dbn259-activity-title','60-minute channel activity',head);
        fields.channelActivityPercent=el('div','dbn259-activity-percent','—',head);
        var meter=el('div','dbn259-activity-meter','',box);
        meter.setAttribute('role','img');fields.channelActivityMeter=meter;
        var legend=el('div','dbn259-activity-legend','',box);
        fields.channelActivityParts=['With viewers','No viewers reported','Missing data'].map(function(label,i){
            var segment=el('span','dbn259-activity-segment dbn259-activity-'+i,'',meter);
            segment.setAttribute('aria-hidden','true');
            var row=el('div','dbn259-activity-row','',legend);
            var swatch=el('span','dbn259-activity-swatch dbn259-activity-'+i,'',row);
            swatch.setAttribute('aria-hidden','true');
            el('span','dbn259-activity-name',label,row);
            return {segment:segment,value:el('span','dbn259-activity-duration','—',row)};
        });
        var streak=el('div','dbn259-activity-streak','',box);
        el('span','dbn259-activity-streak-label','Confirmed activity streak',streak);
        fields.channelActivityStreak=el('span','dbn259-activity-streak-value','—',streak);
        fields.channelActivityNote=el('div','dbn259-activity-note','Awaiting shared history',box);
        box.setAttribute('aria-label','Channel audience activity for the selected range');
    }
    function renderChannelActivity(state,range,late){
        var v=channelActivityModel(state.data,range),hasWindow=v.endAt!==null,stale=!!(late||state.error);
        var status=!hasWindow?(state.error?'unavailable':'collecting'):stale?'stale':v.confirmedMinutes===0?'missing':'ready';
        var pct=v.activePercent===null?'—':v.activePercent.toLocaleString(undefined,{maximumFractionDigits:1})+'%';
        set(fields.channelActivityLabel,range===3600000?'60-minute channel activity':'24-hour channel activity');
        set(fields.channelActivityPercent,v.activePercent===null?'— active':pct+' active');
        setAttr(fields.channelActivityPercent,'title',hasWindow?'Share of all '+v.expectedMinutes+' minute slots with reported viewers; missing minutes remain unknown.':'No timestamped shared window is available.');
        setAttr(fields.channelActivityBox,'data-state',status);
        var counts=[v.activeMinutes,v.zeroMinutes,v.missingMinutes];
        fields.channelActivityParts.forEach(function(part,i){
            var n=counts[i];
            set(part.value,channelActivityDuration(n));
            setAttr(part.segment,'style','width:'+(n===null?0:(100*n/v.expectedMinutes).toFixed(8))+'%');
        });
        setAttr(fields.channelActivityMeter,'aria-label',hasWindow?
            v.activeMinutes+' minutes with viewers, '+v.zeroMinutes+' minutes without reported viewers, '+v.missingMinutes+' missing minutes out of '+v.expectedMinutes:
            'Activity breakdown unavailable until a timestamped history response is received');
        var streak=v.streakMinutes===null?'—':(v.streakLowerBound?'≥ ':'')+channelActivityDuration(v.streakMinutes);
        set(fields.channelActivityStreak,streak);
        var streakTip=v.streakEndReason==='latest-missing'?'Latest minute is missing; the streak is unknown.':
            v.streakEndReason==='latest-zero'?'Latest minute reported no viewers.':
            v.streakEndReason==='window-edge'?'All remaining minutes to the start of the selected window report viewers; the actual streak could be longer.':
            v.streakEndReason==='previous-missing'?'Consecutive positive readings stop at a missing minute; earlier activity is unknown.':
            v.streakEndReason==='previous-zero'?'Consecutive positive readings immediately follow a confirmed no-viewers reading.':'Awaiting shared history.';
        setAttr(fields.channelActivityStreak,'title',streakTip+' Streak is measured as of the window end, never through unsampled time.');
        var note;
        if(!hasWindow)note=state.error?'Shared history unavailable':state.busy?'Loading shared history…':'Awaiting timestamped shared history';
        else{
            var endLabel=channelInspectionTime(v.endAt);
            var endState=v.streakEndReason==='latest-missing'?' · Latest minute missing':v.confirmedMinutes===0?' · No confirmed readings':'';
            note=(stale?'Last known · ':'As of ')+endLabel+' · '+v.confirmedMinutes+'/'+v.expectedMinutes+' readings'+endState;
            if(stale)note+=' · '+(state.error?'Refresh unavailable':'History stale');
        }
        set(fields.channelActivityNote,note);
        v.status=status;
        return v;
    }
    var channelActivitySummary=null;
    // V260: optional comparison, anchored to a common historical minute.
    // No other channel is requested unless chosen in the comparison selector.
    function channelCompareState(owner,open,room){
        return {owner:owner,open:open,room:room,data:null,busy:false,retryAt:0,error:null,revision:0,controller:null};
    }
    var channelCompare=channelCompareState(null,false,null),channelCompareKey=null,channelCompareSummary=null,channelCompareOptionsOwner=null;
    function replaceChannelCompare(owner,open,room){
        var old=channelCompare;
        channelCompare=channelCompareState(owner,open,room);
        channelCompareKey=null;channelCompareSummary=null;
        if(old.controller)old.controller.abort();
    }
    function channelCompareWindow(data,end,range){
        var expected=range/60000,start=end-range+60000,points=[],sum=0,peak=0,active=0;
        if(data){
            // The validated extra tail from Worker V1.7.2 is useful when the
            // two archives end a few minutes apart. Older Workers still work.
            var source=data.comparison&&data.comparison.status==='ready'?data.comparison.samples:data.samples;
            source.forEach(function(p){
                if(p.at>=start&&p.at<=end){points.push(p);sum+=p.count;peak=Math.max(peak,p.count);if(p.count>0)active++;}
            });
        }
        var n=points.length;
        return {points:points,readings:n,expected:expected,average:n?sum/n:null,peak:n?peak:null,activeMinutes:active,activePercent:n?100*active/expected:null};
    }
    function channelCompareModel(primary,other,range){
        if(!primary||!Number.isSafeInteger(primary.lastAt)||!other||!Number.isSafeInteger(other.lastAt))return null;
        // Never compare different periods. Any missing minutes, including the
        // leading edge on an older Worker, remain unknown, not zero.
        var end=Math.min(primary.lastAt,other.lastAt),start=end-range+60000;
        var a=channelCompareWindow(primary,end,range),b=channelCompareWindow(other,end,range);
        var scale=channelChartScale(Math.max(a.peak||0,b.peak||0)),max=scale.max,grid='',ticks=[];
        function xFor(at){return 5+470*(at-start)/Math.max(60000,end-start);}
        function yFor(count){return 150-140*count/max;}
        for(var tick=0;tick<=max;tick+=scale.step){
            var y=yFor(tick);ticks.push({value:tick,y:y});grid+=' M5 '+y.toFixed(2)+' H475';
        }
        for(var i=0;i<=4;i++){var x=(5+470*i/4).toFixed(2);grid+=' M'+x+' 10 V150';}
        function paths(series){
            var path='',dots='',prev=null;
            series.points.forEach(function(p,i){
                var x=xFor(p.at).toFixed(2),y=yFor(p.count).toFixed(2),next=series.points[i+1];
                var contiguous=prev&&p.at-prev.at===60000,continues=next&&next.at-p.at===60000;
                path+=(contiguous?' L':' M')+x+' '+y;
                if(!contiguous&&!continues)dots+=' M'+x+' '+y+' h0.01';
                prev=p;
            });
            series.path=path.trim();series.dots=dots.trim();
        }
        paths(a);paths(b);
        return {startAt:start,endAt:end,rangeMs:range,expected:range/60000,maximum:max,grid:grid.trim(),ticks:ticks,a:a,b:b};
    }
    function makeChannelCompareCard(parent,i){
        var card=el('div','dbn260-compare-card dbn260-compare-card-'+i,'',parent);
        var name=el('div','dbn260-compare-name','—',card);
        var avg=el('div','dbn260-compare-avg','—',card);
        el('div','dbn260-compare-average-label','Avg. viewers',card);
        var info=el('div','dbn260-compare-info','',card);
        var peak=el('div','','',info);el('span','','Peak',peak);var peakValue=el('b','','—',peak);
        var active=el('div','','',info);el('span','','Active',active);var activeValue=el('b','','—',active);
        var coverage=el('div','dbn260-compare-coverage','—',card);
        return {name:name,average:avg,peak:peakValue,active:activeValue,coverage:coverage};
    }
    function makeChannelComparison(parent){
        var toggle=el('button','dbn260-compare-toggle','',parent);
        toggle.setAttribute('type','button');toggle.setAttribute('aria-controls',ID+'-compare');
        fields.compareToggle=toggle;
        el('span','','Compare with another DBN channel',toggle);
        fields.compareChevron=el('span','','▾',toggle);
        fields.compareChevron.setAttribute('aria-hidden','true');
        var body=el('section','dbn260-compare-body','',parent);body.id=ID+'-compare';body.hidden=true;
        body.setAttribute('aria-label','Optional side-by-side channel comparison');fields.compareBody=body;
        var label=el('label','dbn260-compare-label','Compare with',body);
        label.setAttribute('for',ID+'-compare-select');
        var select=el('select','dbn260-compare-select','',body);select.id=ID+'-compare-select';fields.compareSelect=select;
        var blank=el('option','','Select a DBN channel…',select);blank.setAttribute('value','');
        var content=el('div','dbn260-compare-content','',body);content.hidden=true;fields.compareContent=content;
        var control=el('div','dbn260-compare-control','',content);
        el('span','','Aligned audience history',control);
        var ranges=el('div','dbn241-range dbn260-compare-range','',control);
        ranges.setAttribute('role','group');ranges.setAttribute('aria-label','Comparison time range');
        fields.compareRanges=[3600000,86400000].map(function(ms){
            var button=el('button','dbn241-range-button',ms===3600000?'60m':'24h',ranges);button.setAttribute('type','button');
            button.onclick=function(){if(channelWindow!==ms){channelInspectionReset();channelWindow=ms;tick();}};
            return button;
        });
        var stats=el('div','dbn260-compare-stats','',content);
        fields.compareCards=[makeChannelCompareCard(stats,0),makeChannelCompareCard(stats,1)];
        var chart=el('div','dbn260-compare-chart','',content);
        fields.compareY=el('div','dbn260-compare-axis-y','',chart);
        var plot=el('div','dbn260-compare-plot','',chart);
        fields.compareSvg=svgElement('svg',plot,{viewBox:'0 0 480 160',preserveAspectRatio:'none',role:'img','aria-label':'Waiting for shared comparison readings'});
        fields.compareGrid=svgElement('path',fields.compareSvg,{d:'',fill:'none',stroke:'#304b58','stroke-width':'1','vector-effect':'non-scaling-stroke'});
        fields.compareLines=[];fields.compareDots=[];
        ['#7de4ff','#f5cc77'].forEach(function(color,i){
            fields.compareLines.push(svgElement('path',fields.compareSvg,{d:'',fill:'none',stroke:color,'stroke-width':'2.5','stroke-dasharray':i?'6 3':'none','stroke-linejoin':'round','stroke-linecap':'round','vector-effect':'non-scaling-stroke'}));
            fields.compareDots.push(svgElement('path',fields.compareSvg,{d:'',fill:'none',stroke:color,'stroke-width':'5','stroke-linecap':'round','vector-effect':'non-scaling-stroke'}));
        });
        var axis=el('div','dbn260-compare-axis-x','',chart);
        fields.compareX=[el('span','','—',axis),el('span','','—',axis)];
        fields.compareNote=el('div','dbn260-compare-note','Select a channel to compare.',content);
        fields.compareNote.setAttribute('role','status');
        toggle.onclick=function(){
            if(!channelView.open||!channelCompare.owner)return;
            channelCompare.open=!channelCompare.open;tick();
        };
        select.onchange=function(){
            var room=string(select.value).toLowerCase();
            if(!channelCompare.open||!channelView.open)return;
            if(!catalogCache.has(room)||room===channelCompare.owner)room=null;
            if(room!==channelCompare.room){replaceChannelCompare(channelCompare.owner,true,room);tick();}
        };
    }
    function ensureChannelCompareOptions(owner){
        if(channelCompareOptionsOwner===owner)return;
        channelCompareOptionsOwner=owner;
        var select=fields.compareSelect;
        while(select.firstChild)select.firstChild.remove();
        var blank=el('option','','Select a DBN channel…',select);blank.setAttribute('value','');
        Array.from(catalogCache.entries()).filter(function(pair){return pair[0]!==owner;}).sort(function(a,b){
            return a[1].name.localeCompare(b[1].name,undefined,{sensitivity:'base'});
        }).forEach(function(pair){
            var option=el('option','',pair[1].name,select);option.setAttribute('value',pair[0]);
        });
    }
    async function refreshChannelComparison(state,now){
        if(!state.open||!state.room||state.owner!==channelView.room||!channelView.open||state.busy||now<state.retryAt||document.hidden||typeof window.fetch!=='function')return;
        state.busy=true;state.retryAt=now+CHANNEL_HISTORY_POLL;state.revision++;
        var controller=typeof AbortController==='function'?new AbortController():null;
        state.controller=controller;
        var timeout=controller?window.setTimeout(function(){controller.abort();},12000):null;
        try{
            var resp=await window.fetch(CHANNEL_HISTORY_URL+'?room='+encodeURIComponent(state.room),{method:'GET',mode:'cors',credentials:'omit',cache:'default',redirect:'error',signal:controller?controller.signal:undefined});
            if(!resp.ok)throw Error('Comparison history HTTP '+resp.status);
            var raw=await resp.text();
            if(raw.length>200000)throw Error('Comparison history response too large');
            var data=decodeChannelHistory(JSON.parse(raw),state.room,Date.now());
            if(channelCompare===state){state.data=data;state.error=null;}
        }catch(error){
            if(channelCompare===state)state.error=String(error&&error.message||error);
        }finally{
            if(timeout!==null)window.clearTimeout(timeout);
            if(channelCompare===state){state.busy=false;state.controller=null;state.revision++;tick();}
        }
    }
    function renderChannelCompareCard(card,name,series){
        set(card.name,name||'—');
        set(card.average,series&&series.average!==null?series.average.toLocaleString(undefined,{maximumFractionDigits:1}):'—');
        set(card.peak,series&&series.peak!==null?fmtNum.format(series.peak):'—');
        set(card.active,series&&series.activePercent!==null?series.activePercent.toLocaleString(undefined,{maximumFractionDigits:1})+'%':'—');
        set(card.coverage,series?fmtNum.format(series.readings)+'/'+fmtNum.format(series.expected)+' readings':'Awaiting aligned history');
        setAttr(card.coverage,'title','Average and peak use confirmed minute readings only. Activity percentage uses the full shared window; missing minutes are not zeros.');
    }
    function renderChannelComparison(primary,now){
        var state=channelCompare;
        setAttr(fields.compareToggle,'aria-expanded',String(state.open));
        set(fields.compareChevron,state.open?'▴':'▾');setHidden(fields.compareBody,!state.open);
        if(!state.open)return {open:false,room:state.room};
        ensureChannelCompareOptions(state.owner);
        if(fields.compareSelect.value!==(state.room||''))fields.compareSelect.value=state.room||'';
        setHidden(fields.compareContent,!state.room);
        if(!state.room)return {open:true,room:null};
        refreshChannelComparison(state,now);
        var aLate=!!(primary.data&&primary.data.lastAt!==null&&now-primary.data.lastAt>CHANNEL_HISTORY_STALE);
        var bLate=!!(state.data&&state.data.lastAt!==null&&now-state.data.lastAt>CHANNEL_HISTORY_STALE);
        var key=[state.owner,state.room,channelWindow,primary.revision,state.revision,aLate,bLate].join('|');
        if(key!==channelCompareKey){
            channelCompareKey=key;
            var model=channelCompareModel(primary.data,state.data,channelWindow),aName=catalogCache.get(state.owner).name,bName=catalogCache.get(state.room).name;
            fields.compareRanges.forEach(function(btn,i){setAttr(btn,'aria-pressed',String(channelWindow===(i===0?3600000:86400000)));});
            renderChannelCompareCard(fields.compareCards[0],aName,model?model.a:null);
            renderChannelCompareCard(fields.compareCards[1],bName,model?model.b:null);
            var axisModel=model?{samples:1,ticks:model.ticks}:null;
            renderChannelHistoryAxis(fields.compareY,axisModel);
            setAttr(fields.compareGrid,'d',model?model.grid:'M5 10 H475 M5 150 H475 M5 10 V150 M475 10 V150');
            [0,1].forEach(function(i){
                var s=model?(i?model.b:model.a):null;
                setAttr(fields.compareLines[i],'d',s?s.path:'');setAttr(fields.compareDots[i],'d',s?s.dots:'');
            });
            set(fields.compareX[0],model?channelInspectionTime(model.startAt):'—');
            set(fields.compareX[1],model?channelInspectionTime(model.endAt):'—');
            var note,status;
            if(model){
                status=primary.error||state.error||aLate||bLate?'stale':(!model.a.readings||!model.b.readings)?'partial':'ready';
                note='Same window ending '+channelInspectionTime(model.endAt)+' · Missing readings shown as gaps';
                if(!model.a.readings||!model.b.readings)note+=' · '+(!model.a.readings&&!model.b.readings?'No confirmed readings for either channel':(!model.a.readings?aName:bName)+' has no confirmed readings in this window');
                if(aLate||bLate)note+=' · '+(aLate&&bLate?'Both archives':aLate?aName:bName)+' stale';
                if(primary.error||state.error)note+=' · Refresh unavailable';
            }else{
                status=primary.error||state.error?'unavailable':primary.busy||state.busy?'loading':'collecting';
                note=status==='unavailable'?'Shared comparison unavailable · waiting for a successful update':status==='loading'?'Loading shared channel history…':'Waiting for timestamped history from both channels';
            }
            set(fields.compareNote,note);setAttr(fields.compareNote,'data-state',status);
            setAttr(fields.compareSvg,'aria-label',model?'Aligned audience history for '+aName+' (blue solid) and '+bName+' (gold dashed), '+model.a.readings+' and '+model.b.readings+' confirmed minute readings. Missing readings are gaps.':'Shared comparison not yet available.');
            function summary(series){return series?{average:series.average,peak:series.peak,activePercent:series.activePercent,readings:series.readings,expected:series.expected}:null;}
            channelCompareSummary={open:true,room:state.room,primaryRoom:state.owner,rangeMs:channelWindow,status:status,startAt:model?model.startAt:null,endAt:model?model.endAt:null,a:model?summary(model.a):null,b:model?summary(model.b):null};
        }
        return channelCompareSummary;
    }
    function makeChannelHistory(parent){
        var toggle=el('button','dbn241-channel-toggle','',parent);
        toggle.setAttribute('type','button');toggle.setAttribute('aria-controls',ID+'-channel-history');
        fields.channelHistoryToggle=toggle;
        el('span','','Channel history · audience & programs',toggle);
        fields.channelHistoryChevron=el('span','','▾',toggle);
        fields.channelHistoryChevron.setAttribute('aria-hidden','true');
        var body=el('section','dbn241-channel-body','',parent);body.id=ID+'-channel-history';body.hidden=true;
        body.setAttribute('aria-label','Current channel audience and program history');
        fields.channelHistoryBody=body;
        var head=el('div','dbn241-channel-head','',body);
        fields.channelHistoryName=el('span','dbn241-channel-name','',head);
        var controls=el('div','dbn241-range','',head);controls.setAttribute('role','group');controls.setAttribute('aria-label','Channel history time range');
        fields.channelHistoryRanges=[3600000,86400000].map(function(ms){
            var button=el('button','dbn241-range-button',ms===3600000?'60m':'24h',controls);button.setAttribute('type','button');
            button.onclick=function(){if(channelWindow!==ms){channelInspectionReset();channelWindow=ms;tick();}};
            return button;
        });
        var stats=el('div','dbn241-channel-stats','',body);
        fields.channelHistoryStats=['Latest viewers','Peak','Average','Change'].map(function(label){
            var n=el('div','dbn241-channel-stat','',stats);
            el('span','',label,n);return el('span','','—',n);
        });
        fields.channelHistoryStats[0].setAttribute('title','Most recent confirmed reading in the selected period, not an instant live count.');
        fields.channelHistoryStats[3].setAttribute('title','Difference between first and last reported readings in this time range.');
        makeChannelYesterday(body);
        var chart=el('div','dbn241-channel-chart','',body);
        var y=el('div','dbn241-channel-axis-y','',chart);
        fields.channelHistoryY=y;
        var plot=el('div','dbn241-channel-plot','',chart);
        fields.channelHistorySvg=svgElement('svg',plot,{viewBox:'0 0 480 160',preserveAspectRatio:'none',role:'img','aria-label':'Channel audience history is loading.'});
        var defs=svgElement('defs',fields.channelHistorySvg,{});
        var fillId=ID+'-channel-history-gradient';
        var gradient=svgElement('linearGradient',defs,{id:fillId,x1:'0%',y1:'0%',x2:'0%',y2:'100%'});
        svgElement('stop',gradient,{offset:'0%','stop-color':'#57ddff','stop-opacity':'.40'});
        svgElement('stop',gradient,{offset:'100%','stop-color':'#3e94ba','stop-opacity':'.045'});
        fields.channelHistoryGrid=svgElement('path',fields.channelHistorySvg,{d:'',fill:'none',stroke:'#304b58','stroke-width':'1','vector-effect':'non-scaling-stroke'});
        fields.channelHistoryArea=svgElement('path',fields.channelHistorySvg,{d:'',fill:'url(#'+fillId+')',stroke:'none'});
        fields.channelHistoryGlow=svgElement('path',fields.channelHistorySvg,{d:'',fill:'none',stroke:'#48daff','stroke-width':'7','stroke-opacity':'.19','stroke-linejoin':'round','stroke-linecap':'round','vector-effect':'non-scaling-stroke'});
        fields.channelHistoryLine=svgElement('path',fields.channelHistorySvg,{d:'',fill:'none',stroke:'#7de4ff','stroke-width':'3','stroke-linejoin':'round','stroke-linecap':'round','vector-effect':'non-scaling-stroke'});
        fields.channelHistoryDots=svgElement('path',fields.channelHistorySvg,{d:'',fill:'none',stroke:'#b5f2ff','stroke-width':'4.5','stroke-linecap':'round','vector-effect':'non-scaling-stroke'});
        fields.channelHistoryLatestHalo=svgElement('path',fields.channelHistorySvg,{d:'',fill:'none',stroke:'#42caff','stroke-width':'12','stroke-opacity':'.28','stroke-linecap':'round','vector-effect':'non-scaling-stroke'});
        fields.channelHistoryLatest=svgElement('path',fields.channelHistorySvg,{d:'',fill:'none',stroke:'#edfaff','stroke-width':'6','stroke-linecap':'round','vector-effect':'non-scaling-stroke'});
        var x=el('div','dbn241-channel-axis-x','',chart);
        fields.channelHistoryX=[el('span','','—',x),el('span','','—',x)];
        makeChannelInspection(plot,body);
        fields.channelHistoryNote=el('div','dbn241-channel-note','Open to load shared readings.',body);
        fields.channelHistoryNote.setAttribute('role','status');
        makeChannelActivity(body);
        makeChannelComparison(body);
        makeRecentPrograms(body);
        toggle.onclick=function(){
            if(!channelView.room||toggle.disabled)return;
            setDashboardExpanded('channelHistory',!channelView.open);
        };
    }
    async function refreshChannelHistory(state,now){
        if(!state.open||!state.room||state.busy||now<state.retryAt||document.hidden||typeof window.fetch!=='function')return;
        state.busy=true;state.lastRequestAt=now;state.retryAt=now+CHANNEL_HISTORY_POLL;state.revision++;
        var controller=typeof AbortController==='function'?new AbortController():null;
        state.controller=controller;
        var timeout=controller?window.setTimeout(function(){controller.abort();},12000):null;
        try{
            var resp=await window.fetch(CHANNEL_HISTORY_URL+'?room='+encodeURIComponent(state.room),{method:'GET',mode:'cors',credentials:'omit',cache:'default',redirect:'error',signal:controller?controller.signal:undefined});
            if(!resp.ok)throw Error(resp.status===404?'Channel history Worker not deployed':'Channel history HTTP '+resp.status);
            var raw=await resp.text();
            if(raw.length>200000)throw Error('Channel history response too large');
            var data=decodeChannelHistory(JSON.parse(raw),state.room,Date.now());
            if(channelView===state){state.data=data;state.error=null;}
        }catch(error){
            if(channelView===state)state.error=String(error&&error.message||error);
        }finally{
            if(timeout!==null)window.clearTimeout(timeout);
            if(channelView===state){state.busy=false;state.controller=null;state.revision++;tick();}
        }
    }
    // V243: integer, zero-origin scale with <=5 horizontal tick labels.
    function channelChartScale(peak){
        if(peak<=4)return {max:Math.max(1,peak),step:1};
        var target=peak/4,power=Math.pow(10,Math.floor(Math.log10(target))),step=power;
        [1,2,5,10].some(function(f){step=f*power;return step>=target;});
        step=Math.max(1,Math.round(step));
        return {max:Math.ceil(peak/step)*step,step:step};
    }
    function channelChartModel(data,range){
        if(!data||data.lastAt===null)return null;
        var end=data.lastAt,fullStart=end-range+60000;
        var samples=data.samples.filter(function(p){return p.at>=fullStart&&p.at<=end;});
        if(!samples.length)return {start:fullStart,end:end,samples:0};
        // Zoom only the empty leading span, not gaps between recorded readings or
        // missing readings after the most recent real observation. Keep coverage explicit.
        var start=Math.max(fullStart,Math.min(samples[0].at,end-60000));
        var peak=0,low=Infinity,sum=0,peakPoint=null,lowPoint=null,readingByMinute=new Map();
        samples.forEach(function(p){
            if(p.count>=peak){peak=p.count;peakPoint=p;}
            if(p.count<=low){low=p.count;lowPoint=p;}
            sum+=p.count;readingByMinute.set(p.at,p.count);
        });
        var scale=channelChartScale(peak),max=scale.max,
            line='',dots='',area='',segment=[],ticks=[],grid='',previous=null,latest='';
        function xFor(at){return 5+470*(at-start)/Math.max(60000,end-start);}
        function yFor(n){return 150-140*n/max;}
        for(var tick=0;tick<=max;tick+=scale.step){
            var yy=yFor(tick).toFixed(2);ticks.push({value:tick,y:Number(yy)});
            grid+=' M5 '+yy+' H475';
        }
        for(var i=0;i<=4;i++){var xx=(5+470*i/4).toFixed(2);grid+=' M'+xx+' 10 V150';}
        function flushSegment(){
            if(segment.length>1){
                var first=segment[0],last=segment[segment.length-1];
                area+=' M'+first.x+' 150 L'+first.x+' '+first.y;
                for(var j=1;j<segment.length;j++)area+=' L'+segment[j].x+' '+segment[j].y;
                area+=' L'+last.x+' 150 Z';
            }
            if(segment.length===1 && range!==3600000)dots+=' M'+segment[0].x+' '+segment[0].y+' h0.01';
            segment=[];
        }
        samples.forEach(function(p){
            var x=xFor(p.at).toFixed(2),y=yFor(p.count).toFixed(2);
            var contiguous=previous&&p.at-previous.at===60000;
            if(!contiguous)flushSegment();
            line+=(contiguous?' L':' M')+x+' '+y;
            segment.push({x:x,y:y});
            if(range===3600000)dots+=' M'+x+' '+y+' h0.01';
            latest='M'+x+' '+y+' h0.01';
            previous=p;
        });
        flushSegment();
        var last=samples[samples.length-1];
        return {start:start,end:end,fullStart:fullStart,zoomed:start>fullStart,samples:samples.length,peak:peak,low:low,peakPoint:peakPoint,lowPoint:lowPoint,readingByMinute:readingByMinute,avg:sum/samples.length,
            latestCount:last.count,latestAt:last.at,change:samples.length>1?last.count-samples[0].count:null,max:max,
            ticks:ticks,grid:grid.trim(),line:line.trim(),area:area.trim(),dots:dots.trim(),latest:latest};
    }
    function renderChannelHistoryAxis(node,model){
        node.textContent='';
        var ticks=model&&model.samples?model.ticks:[{value:'—',y:10},{value:0,y:150}];
        // Axis labels match the SVG grid in normalized vertical coordinates.
        ticks.slice().reverse().forEach(function(t){
            var label=el('span','',typeof t.value==='number'?fmtNum.format(t.value):t.value,node);
            label.style.top=(t.y/160*100)+'%';
        });
    }
    function renderChannelHistory(network,now){
        var key=string(network.currentRank&&network.currentRank.room).toLowerCase();
        var member=catalogCache.get(key),room=member?key:null;
        if(channelView.room!==room){
            if(channelView.controller)channelView.controller.abort();
            channelView={room:room,open:false,data:null,busy:false,retryAt:0,error:null,revision:0,controller:null};
            channelInspectionModel=null;channelInspectionReset();channelActivitySummary=null;replaceChannelCompare(room,false,null);channelLastRenderKey=null;channelWindow=3600000;
        }
        var state=channelView,toggle=fields.channelHistoryToggle,wanted=!!member&&dashboardExpanded('channelHistory');
        if(state.open!==wanted){
            state.open=wanted;
            if(!wanted){channelInspectionReset();channelCompare.open=false;}
        }
        if(toggle.disabled!==!member)toggle.disabled=!member;
        setAttr(toggle,'title',member?'Show or hide shared audience and program history for '+member.name:'This room is outside the DBN public roster.');
        setAttr(toggle,'aria-expanded',String(state.open));set(fields.channelHistoryChevron,state.open?'▴':'▾');
        setHidden(fields.channelHistoryBody,!state.open);
        if(!state.open||!member)return {room:room,open:false};
        refreshChannelHistory(state,now);
        var late=!!(state.data&&state.data.lastAt!==null&&now-state.data.lastAt>CHANNEL_HISTORY_STALE);
        var signature=[room,channelWindow,state.revision,late].join('|');
        if(signature!==channelLastRenderKey){
            channelLastRenderKey=signature;
            var model=channelChartModel(state.data,channelWindow),known=model&&model.samples>0;
            set(fields.channelHistoryName,member.name);
            fields.channelHistoryRanges.forEach(function(button,i){setAttr(button,'aria-pressed',String(channelWindow===(i===0?3600000:86400000)));});
            set(fields.channelHistoryStats[0],known?fmtNum.format(model.latestCount):'—');
            set(fields.channelHistoryStats[1],known?fmtNum.format(model.peak):'—');
            set(fields.channelHistoryStats[2],known?model.avg.toLocaleString(undefined,{maximumFractionDigits:1}):'—');
            var change=known?model.change:null;
            set(fields.channelHistoryStats[3],change===null||change===undefined?'—':change>0?'+'+fmtNum.format(change):change<0?'−'+fmtNum.format(-change):'0');
            setAttr(fields.channelHistoryStats[3],'data-dir',change>0?'up':change<0?'down':'same');
            renderChannelHistoryAxis(fields.channelHistoryY,model);
            var time=function(at){return new Date(at).toLocaleTimeString([],{hour:'numeric',minute:'2-digit',hour12:true});};
            var axisTime=function(at){return (channelWindow===86400000?new Date(at).toLocaleDateString([],{month:'numeric',day:'numeric'})+' ':'')+time(at);};
            set(fields.channelHistoryX[0],model?axisTime(model.start):'—');set(fields.channelHistoryX[1],model?axisTime(model.end):'—');
            setAttr(fields.channelHistoryGrid,'d',known?model.grid:'M5 10 H475 M5 150 H475 M5 10 V150 M475 10 V150');
            setAttr(fields.channelHistoryArea,'d',known?model.area:'');setAttr(fields.channelHistoryGlow,'d',known?model.line:'');
            setAttr(fields.channelHistoryLine,'d',known?model.line:'');setAttr(fields.channelHistoryDots,'d',known?model.dots:'');
            setAttr(fields.channelHistoryLatest,'d',known?model.latest:'');setAttr(fields.channelHistoryLatestHalo,'d',known?model.latest:'');
            updateChannelInspection(model);
            setAttr(fields.channelHistorySvg,'aria-label',known?member.name+' audience history: '+model.samples+' of '+(channelWindow/60000)+' minute readings, latest '+model.latestCount+', peak '+model.peak+', average '+model.avg.toFixed(1)+'. '+(model.zoomed?'Chart zoomed to available history. ':'')+'Missing readings are gaps.':'No channel audience readings available.');
            var note=known?model.samples+' of '+(channelWindow/60000)+' minute readings'+(model.zoomed?' · Showing available history':'')+(model.samples===1?' · One reading; no trend yet':'')+' · Latest reading '+time(model.latestAt):
                state.busy&&!state.data?'Loading shared history…':state.data?'Building channel history · no confirmed readings yet':'Shared channel history unavailable';
            if(state.error)note=(known?note+' · Refresh unavailable':'Channel history unavailable · check Worker deployment');
            else if(late)note+=' · History is stale';
            else if(known)note+=' · 0 means no viewers reported';
            set(fields.channelHistoryNote,note);setAttr(fields.channelHistoryNote,'data-state',state.error||late?'unavailable':'ready');
            channelActivitySummary=renderChannelActivity(state,channelWindow,late);
        }
        var comparison=renderChannelComparison(state,now);
        var yesterday=renderChannelYesterday(network,state);
        var recentPrograms=renderRecentPrograms(state,now);
        return {room:room,open:true,comparison:comparison,activity:channelActivitySummary,yesterday:yesterday,recentPrograms:recentPrograms,lastAt:state.data?state.data.lastAt:null,readings:state.data?state.data.samples.length:0,rangeMs:channelWindow,busy:state.busy,error:state.error,stale:late};
    }

    // One fixed, deterministic permutation of the roster. Calendar dates in
    // America/Los_Angeles advance exactly one slot, including across DST changes.
    // No server, browser storage, random calls, additional timers, or room joins.
    function dailyFeatureHash(value){
        var h=2166136261;
        for(var i=0;i<value.length;i++)h=Math.imul(h^value.charCodeAt(i),16777619)>>>0;
        return h;
    }
    var featureOrder=DBN_ROOMS.map(function(room){return room.toLowerCase();}).sort(function(a,b){
        return dailyFeatureHash('dbn-daily-v1:'+a)-dailyFeatureHash('dbn-daily-v1:'+b)||(a<b?-1:a>b?1:0);
    });
    var featureEpoch=Math.floor(Date.UTC(2026,11,29)/86400000),featureFormatter=null,featureMinute=null,featureDay=null;
    function featuredDate(now){
        var minute=Math.floor(now/60000);
        if(minute===featureMinute)return featureDay;
        featureMinute=minute;
        try{
            if(!featureFormatter)featureFormatter=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',year:'numeric',month:'numeric',day:'numeric'});
            var parts={},formatted=featureFormatter.formatToParts(new Date(now));
            formatted.forEach(function(p){if(p.type==='year'||p.type==='month'||p.type==='day')parts[p.type]=Number(p.value);});
            var ordinal=Math.floor(Date.UTC(parts.year,parts.month-1,parts.day)/86400000);
            if(!Number.isSafeInteger(ordinal))throw Error('Invalid day');
            var months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
            var key=String(parts.year)+'-'+String(parts.month).padStart(2,'0')+'-'+String(parts.day).padStart(2,'0');
            featureDay={ordinal:ordinal,key:key,label:months[parts.month-1]+' '+parts.day};
        }catch(_){featureDay=null;}
        return featureDay;
    }
    function mountDailyFeature(parent){
        var box=el('section','dbn245-feature','',parent);
        box.setAttribute('aria-label','DBN Channel of the Day');
        var left=el('div','dbn245-feature-title','',box);
        var heading=el('div','dbn245-feature-label','',left);
        el('span','dbn245-feature-star','★',heading).setAttribute('aria-hidden','true');
        el('span','','Channel of the Day',heading);
        fields.featureDate=el('div','dbn245-feature-date','Changes at midnight PT',left);
        var link=fields.featureLink=el('a','dbn245-feature-link','',box);
        var info=el('div','dbn245-feature-info','',link);
        fields.featureName=el('span','dbn245-feature-name','Selecting channel…',info);
        fields.featureProgram=el('span','dbn245-feature-program','Program information unavailable',info);
        var meta=el('div','dbn245-feature-meta','',link);
        fields.featureCount=el('span','dbn245-feature-count','Viewers pending',meta);
        fields.featureAction=el('span','dbn245-feature-action','Visit channel ›',meta);
        fields.featureBox=box;
    }
    function renderDailyFeature(network,now){
        var day=featuredDate(now);
        if(!day||!featureOrder.length){
            set(fields.featureDate,'Daily selection unavailable');
            setHidden(fields.featureLink,true);
            return null;
        }
        var index=((day.ordinal-featureEpoch)%featureOrder.length+featureOrder.length)%featureOrder.length;
        var key=featureOrder[index],member=catalogCache.get(key);
        if(!member){setHidden(fields.featureLink,true);return null;}
        setHidden(fields.featureLink,false);
        var fresh=!!(network.available&&!network.stale&&!networkError&&networkCache&&network.listed>0);
        var count=null,title=null;
        if(fresh){
            var row=networkCache.rooms.find(function(r){return r.room.toLowerCase()===key;});
            if(row&&row.count>0)count=row.count;
            else if(network.spotlightReady&&networkCache.previous&&networkCache.previous.active.length>0&&!networkCache.previous.active.includes(key))count=0;
            var titlesFresh=Number.isSafeInteger(networkCache.titlesAt)&&networkCache.titlesAt>=0&&networkCache.titlesAt<=networkCache.at&&networkCache.at-networkCache.titlesAt<=FRESH_MS&&now-networkCache.titlesAt<SPOT_MAX_AGE;
            if(row&&titlesFresh)title=cleanDirectoryTitle(row.nowPlaying);
        }
        var current=string(network.currentRank&&network.currentRank.room).toLowerCase()===key;
        var state=count===null?'unknown':count>0?'active':'inactive';
        var countLabel=count===null?(networkError||network.available?'Viewers unknown':'Viewers pending'):count===0?'0 reported':fmtNum.format(count)+(count===1?' viewer':' viewers');
        set(fields.featureDate,day.label+' · Changes at midnight PT');
        set(fields.featureName,member.name);
        set(fields.featureProgram,title?'Now playing: '+title:'Program information unavailable');
        setAttr(fields.featureProgram,'data-reported',String(!!title));
        set(fields.featureCount,countLabel);
        setAttr(fields.featureCount,'data-state',state);
        setAttr(fields.featureCount,'title',state==='active'?'Public directory viewer count.':state==='inactive'?'No viewers reported in two recent directory readings; not a guaranteed live zero.':'No confirmed fresh viewer count.');
        set(fields.featureAction,current?'Current channel':'Visit channel ›');
        setAttr(fields.featureLink,'href','/r/'+encodeURIComponent(member.room));
        setAttr(fields.featureLink,'aria-current',current?'page':'false');
        setAttr(fields.featureLink,'aria-label',(current?'Current channel: ':'Visit ')+member.name+' — Channel of the Day, '+countLabel+(title?', now playing '+title:''));
        return {room:member.room,name:member.name,date:day.key,timeZone:'America/Los_Angeles',cycleIndex:index+1,rosterSize:featureOrder.length,count:count,countState:state,nowPlaying:title,current:current};
    }

    function mount() {
        var motd = document.getElementById('motd');
        if (!motd || !document.head) return false;
        if (!document.getElementById(STYLE)) {
            var style = document.createElement('style');
            style.id = STYLE; style.textContent = css; document.head.appendChild(style);
        }
        if (!bar) {
            inset = el('div', '', ''); inset.id = INSET;
            bar = el('section', '', '', inset); bar.id = ID;
            bar.setAttribute('aria-label','DBN network dashboard');
            var head=el('div','dbn227-head','',bar);
            var live=el('div','dbn227-live','DBN • CONNECTING',head);
            var headTools=el('div','dbn264-head-tools','',head);
            fields={live:live,refresh:el('button','dbn227-refresh dbn268-health-toggle','Data pending ▾',headTools),trends:[],trendColumns:[],spotlights:[],gems:[]};
            makeDataHealth(bar);
            makeDashboardCustomize(headTools,bar);
            var grid=el('div','dbn227-grid','',bar);
            var rankCell=el('div','dbn227-cell dbn227-current-channel','',grid);
            var currentRankLabel=el('div','dbn227-label','Current channel ranking',rankCell);
            var rankPair=el('div','dbn256-ranks','',rankCell);
            var liveRank=el('div','dbn256-rank dbn256-live-rank','',rankPair);
            el('div','dbn256-rank-caption','Live ranking',liveRank);
            fields.currentRank=el('div','dbn227-value dbn227-current-rank-value','—',liveRank);
            fields.currentRankNote=el('div','dbn227-current-rank-note','Public directory pending',liveRank);
            var dayRank=el('div','dbn256-rank dbn256-day-rank','',rankPair);
            el('div','dbn256-rank-caption','24-hour ranking',dayRank);
            fields.currentDayRank=el('div','dbn227-value dbn256-day-rank-value','—',dayRank);
            fields.currentDayRankNote=el('div','dbn227-current-rank-note dbn256-day-rank-note','Building shared 24h history',dayRank);
            fields.currentShare=el('div','dbn256-current-share','Network audience share · waiting for fresh counts',rankCell);
            makeIndividualRecord(rankCell);
            makeChannelHistory(rankCell);
            var historyBox=el('div','dbn227-history','',rankCell);
            var historyHead=el('div','dbn227-history-head','',historyBox);
            el('div','dbn227-label','Network audience history',historyHead);
            var historyControls=el('div','dbn229-history-controls','',historyHead);
            fields.historySource=el('span','dbn229-history-source','Local',historyControls);
            var range=el('div','dbn229-history-range','',historyControls);range.setAttribute('role','group');range.setAttribute('aria-label','Audience history time range');
            fields.historyRanges=[AUD_WINDOW_MS,DAILY_WINDOW_MS].map(function(ms){
                var button=el('button','dbn229-range-button',ms===AUD_WINDOW_MS?'60m':'24h',range);
                button.setAttribute('type','button');
                button.setAttribute('aria-pressed',String(historyWindowMs===ms));
                button.onclick=function(){if(historyWindowMs!==ms){clearHistoryInspection();historyWindowMs=ms;tick();}};
                return button;
            });
            makeAudienceExport(historyControls);
            var historyStats=el('div','dbn227-history-stats','',historyBox);
            fields.historyStats=['Peak','Avg','Low'].map(function(label){
                var stat=el('div','dbn227-history-stat','',historyStats);
                el('span','dbn227-history-stat-label',label,stat);
                return el('span','dbn227-history-stat-value','—',stat);
            });
            var historyChart=el('div','dbn227-history-chart','',historyBox);
            var historyY=el('div','dbn227-history-y','',historyChart);
            fields.historyYMax=el('span','','—',historyY);fields.historyYMid=el('span','','—',historyY);fields.historyYMin=el('span','','—',historyY);
            var historyPlot=el('div','dbn227-history-plot','',historyChart);
            fields.historySvg=svgElement('svg',historyPlot,{viewBox:'0 0 480 76',preserveAspectRatio:'none',role:'img','aria-label':'Network audience history is collecting readings.'});
            svgElement('path',fields.historySvg,{d:'M4 5 H476 M4 38 H476 M4 71 H476 M4 5 V71 M122 5 V71 M240 5 V71 M358 5 V71 M476 5 V71',fill:'none',stroke:'#365044','stroke-width':'1','vector-effect':'non-scaling-stroke'});
            fields.historyLine=svgElement('path',fields.historySvg,{d:'',fill:'none',stroke:'#93e7b3','stroke-width':'2.1','stroke-linejoin':'round','stroke-linecap':'round','vector-effect':'non-scaling-stroke'});
            fields.historyDots=svgElement('path',fields.historySvg,{d:'',fill:'none',stroke:'#baf6ce','stroke-width':'3.2','stroke-linecap':'round','vector-effect':'non-scaling-stroke'});
            fields.historyPeakMarker=svgElement('path',fields.historySvg,{d:'',fill:'#f2cd81',stroke:'#1b2219','stroke-width':'1.2','vector-effect':'non-scaling-stroke','aria-hidden':'true','pointer-events':'none'});
            fields.historyGuide=svgElement('path',fields.historySvg,{d:'',fill:'none',stroke:'#b2d8c2','stroke-width':'1','stroke-dasharray':'3 3','vector-effect':'non-scaling-stroke','aria-hidden':'true','pointer-events':'none'});
            fields.historySelectDot=svgElement('path',fields.historySvg,{d:'',fill:'none',stroke:'#f0fff4','stroke-width':'6','stroke-linecap':'round','vector-effect':'non-scaling-stroke','aria-hidden':'true','pointer-events':'none'});
            fields.historyPlot=historyPlot;
            fields.historyTip=el('div','dbn231-history-tip','',historyPlot);
            fields.historyTip.id=ID+'-reading-tip';fields.historyTip.setAttribute('role','tooltip');fields.historyTip.hidden=true;
            var tipHead=el('div','dbn231-tip-head','',fields.historyTip);
            fields.historyTipValue=el('span','dbn231-tip-value','',tipHead);
            fields.historyTipPeak=el('span','dbn231-tip-peak','PEAK',tipHead);fields.historyTipPeak.hidden=true;
            fields.historyTipTime=el('div','dbn231-tip-time','',fields.historyTip);
            fields.historyTipDelta=el('div','dbn231-tip-delta','',fields.historyTip);
            fields.historyAnnouncement=el('span','dbn231-announcement','',historyPlot);
            fields.historyAnnouncement.setAttribute('aria-live','polite');fields.historyAnnouncement.setAttribute('aria-atomic','true');
            wireHistoryInspection(historyPlot);
            var historyX=el('div','dbn227-history-x','',historyChart);
            historyX.setAttribute('aria-label','Local time axis');
            fields.historyXTicks=Array.from({length:5},function(){return el('span','','—',historyX);});
            fields.historyNote=el('div','dbn227-history-note','Collecting audience readings',historyBox);
            var audience=el('div','dbn227-cell','',grid);
            el('div','dbn227-label','Network audience',audience);
            fields.audience=el('div','dbn227-value','—',audience);
            fields.momentum=el('div','dbn227-momentum','5-minute trend pending',audience);
            fields.yesterday=el('div','dbn255-yesterday','Yesterday comparison · collecting history',audience);
            fields.activity=el('div','dbn227-activity','',audience);
            var activityHead=el('div','dbn227-activity-header','',fields.activity);
            el('div','dbn227-label','Channel activity',activityHead);
            fields.activityPercent=el('span','dbn227-activity-percent','Directory pending',activityHead);
            fields.activityTrack=el('div','dbn227-activity-track','',fields.activity);
            fields.activityTrack.setAttribute('role','img');
            fields.activityFill=el('div','dbn227-activity-fill','',fields.activityTrack);
            var activityCounts=el('div','dbn227-activity-counts','',fields.activity);
            fields.activityActive=el('span','dbn227-activity-active','— active channels',activityCounts);
            fields.activityInactive=el('span','dbn227-activity-inactive','— inactive channels',activityCounts);
            var rising=el('div','dbn227-rising','',audience);
            var risingHead=el('div','dbn227-rising-head','',rising);
            el('div','dbn227-label','Fastest rising channel',risingHead);
            fields.risingWindow=el('div','dbn227-rising-window','5 min',risingHead);
            var risingBody=el('div','dbn227-rising-body','',rising);
            fields.risingLink=el('a','dbn227-rising-link','',risingBody);fields.risingLink.hidden=true;
            fields.risingName=el('span','dbn227-rising-name','',fields.risingLink);
            fields.risingCount=el('span','dbn227-rising-count','',fields.risingLink);
            fields.risingEmpty=el('div','dbn227-rising-empty','Collecting 5-minute history',risingBody);
            var dailyPeak=el('div','dbn227-daily-peak','',audience);
            var dailyHead=el('div','dbn227-daily-head','',dailyPeak);
            el('div','dbn227-label','24-hour audience peak',dailyHead);
            fields.dailyCoverage=el('span','dbn227-daily-coverage','Collecting history',dailyHead);
            fields.dailyValue=el('div','dbn227-daily-value','—',dailyPeak);
            fields.dailyTime=el('div','dbn227-daily-time','Waiting for audience readings',dailyPeak);
            mountDailyFeature(bar);
            var discovery=el('div','dbn227-discovery','',bar);
            var trending=el('div','dbn227-cell dbn227-trending','',discovery);
            var rankHead=el('div','dbn227-rank-header','',trending);
            el('div','dbn227-label','Top 10 DBN channels',rankHead);
            var rankTools=el('div','dbn253-rank-tools','',rankHead);
            makeLeaderboardToggle(rankTools);
            fields.rankWindow=el('div','dbn227-rank-window','History pending',rankTools);
            var links=el('div','dbn227-trends','',trending);
            // Separate sequential columns preserve rank order in the DOM and on narrow screens.
            fields.trendColumns=[el('div','dbn227-trend-column','',links),el('div','dbn227-trend-column','',links)];
            fields.trendColumns.forEach(function(col){col.hidden=true;});
            for(var i=0;i<10;i++){
                var a=el('a','dbn227-trend'+(i<3?' dbn227-podium dbn227-podium-'+(i+1):''),'',fields.trendColumns[Math.floor(i/5)]);a.hidden=true;
                fields.trends.push({link:a,rank:el('span','dbn227-rank',String(i+1)+'.',a),name:el('span','dbn227-name','',a),movement:el('span','dbn227-movement','…',a),count:el('span','dbn227-trend-count','',a)});
            }
            fields.empty=el('div','dbn227-empty','Public directory pending',links);
            var spot=el('div','dbn227-cell dbn227-spotlight-cell','',discovery);
            el('div','dbn227-label','Inactive channel spotlight',spot);
            var spotLinks=el('div','dbn227-spotlights','',spot);
            for(var j=0;j<3;j++){
                var link=el('a','dbn227-spotlight','',spotLinks);link.hidden=true;
                fields.spotlights.push({link:link,name:el('span','dbn227-spotlight-name','',link)});
            }
            fields.spotEmpty=el('div','dbn227-empty','Public directory pending',spotLinks);
            fields.spotNote=el('div','dbn227-spotlight-note','Checking public channel viewer counts.',spot);
            makeProgramBoard(bar);
            var gems=el('div','dbn227-gems','',bar);
            var gemTitle=el('div','dbn227-gems-title','',gems);
            el('div','dbn227-label','Hidden Gems',gemTitle);
            el('div','dbn227-gems-caption','1–3 viewers • rotates every 5 min',gemTitle);
            var gemList=el('div','dbn227-gem-list','',gems);
            for(var k=0;k<3;k++){
                var gemLink=el('a','dbn227-gem','',gemList);gemLink.hidden=true;
                fields.gems.push({link:gemLink,name:el('span','dbn227-gem-name','',gemLink),count:el('span','dbn227-gem-count','',gemLink)});
            }
            fields.gemEmpty=el('div','dbn227-empty','Waiting for fresh viewer counts',gemList);
            makeRecordBook(bar);
            mountActivityHeatmap(bar);
            fields.layout={grid:grid,rankCell:rankCell,discovery:discovery,sections:{
                rank:[currentRankLabel,rankPair,fields.currentShare,fields.individualRecord.box],channelHistory:[fields.channelHistoryToggle],
                networkHistory:[historyBox],yesterday:[fields.yesterday],activity:[fields.activity],rising:[rising],
                dailyPeak:[dailyPeak],featured:[fields.featureBox],topChannels:[trending],spotlight:[spot],
                programBoard:[fields.programBoard.box],gems:[gems],recordBook:[fields.recordBook.box],heatmap:[fields.heatSection]
            }};
            Object.keys(fields.layout.sections).forEach(function(id){fields.layout.sections[id].forEach(function(node){node.setAttribute('data-dbn264-section',id);});});
            dashboardLayoutDirty=true;dashboardMenuDirty=true;

        }
        // Mount at the end once. Do not fight later MOTD additions (reporter, shuffle, etc.)
        // by moving an already attached dashboard every second; that can trigger layout/scroll jumps.
        // A replaced or detached MOTD still gets its dashboard reattached at the bottom.
        if (bar.parentNode !== inset) inset.appendChild(bar);
        mountChannelSurf(motd);
        if (inset.parentNode !== motd) motd.appendChild(inset);
        return true;
    }
    function number(v) {
        if (typeof v !== 'number' && (typeof v !== 'string' || !v.trim())) return null;
        var n = Number(v); return Number.isFinite(n) && n >= 0 ? n : null;
    }
    function duration(v) {
        if (typeof v !== 'string' || !v.includes(':')) return number(v);
        var p = v.trim().split(':');
        if (p.length < 2 || p.length > 3 || p.some(function(x){return !/^\d+$/.test(x);})) return null;
        return p.reduce(function(a,x){return a*60+Number(x);},0);
    }
    function mediaLength(m) {
        if (!m) return null;
        var s = number(m.seconds); if (s > 0) return s;
        s = duration(m.duration); return s > 0 ? s : null;
    }
    function string(v) { return v == null ? '' : String(v); }
    function data(row, key) {
        if (!row) return null;
        try { if (typeof window.jQuery === 'function') { var value = window.jQuery(row).data(key); if (value != null) return value; } } catch (_) {}
        try { var raw = row.getAttribute('data-' + key); return key === 'media' && raw ? JSON.parse(raw) : raw; } catch (_) { return null; }
    }
    function fromRow(row) {
        if (!row) return null;
        var m = data(row,'media') || {};
        if (m.media && !m.id) m = m.media;
        var name = row.querySelector('.qe_title, .queue_title');
        return {uid:string(data(row,'uid')),id:string(m.id),type:string(m.type),title:string(m.title || (name && name.textContent)).trim(),length:mediaLength(m),overrideDuration:duration(m.duration)};
    }
    function snapshot() {
        var queue=document.getElementById('queue'), row=queue&&queue.querySelector('li.queue_entry.queue_active');
        var current=fromRow(row),uid=string(window.PL_CURRENT);
        if(current&&uid&&current.uid&&current.uid!==uid)return {uid:uid,current:null,row:null,queue:queue,transition:true};
        if(!current){
            var t=document.getElementById('currenttitle');
            var name=t?t.textContent.replace(/^\s*Currently Playing\s*:?\s*/i,'').trim():'';
            if(name)current={uid:uid,id:'',type:'',title:name,length:null};
        }
        return {uid:uid||(current&&current.uid)||'',current:current,row:row,queue:queue,transition:false};
    }
    function tailRuntime(s,now) {
        if(!s.row||s.transition)return null;
        if(cycleCache&&!cycleDirty&&cycleCache.row===s.row&&cycleCache.queue===s.queue&&now-cycleCache.at<5000)return cycleCache;
        var seconds=0,unknown=0;
        for(var row=s.row.nextElementSibling;row;row=row.nextElementSibling){
            if(!row.matches('li.queue_entry'))continue;
            var media=data(row,'media')||{};
            if(media.media&&!media.id)media=media.media;
            var len=mediaLength(media);
            if(len===null)unknown++;else seconds+=len;
        }
        cycleCache={row:s.row,queue:s.queue,seconds:seconds,unknown:unknown,at:now};cycleDirty=false;
        return cycleCache;
    }
    function matches(m, sample) {
        if (!m || !sample) return false;
        return !!(m.id && sample.id && m.id === sample.id && (!m.type || !sample.type || m.type === sample.type));
    }
    function samplePacket(value) {
        if (!value || typeof value !== 'object') return null;
        var m = value.media && typeof value.media === 'object' ? value.media : value;
        var pos = number(value.currentTime != null ? value.currentTime : m.currentTime);
        var pause = typeof value.paused === 'boolean' ? value.paused : m.paused;
        if (pos === null || typeof pause !== 'boolean') return null;
        return {id:string(m.id || value.id),type:string(m.type || value.type),pos:pos,paused:pause,length:mediaLength(m),title:string(m.title),uid:string(window.PL_CURRENT),at:Date.now()};
    }
    function onMedia(value) {
        var sample = samplePacket(value);
        if (sample) pending = sample;
    }
    function onChange(value) {
        anchor = null; pending = null; activeSince = Date.now();
        onMedia(value);
    }
    function onCurrent() { anchor = null; pending = null; activeSince = Date.now(); cycleDirty=true; }
    function onDisconnect() { anchor = null; pending = null; serverMeta = null; statsDirty = true; cycleDirty=true; }
    function onPlaylistMeta(value) {
        if(!value || typeof value!=='object')return;
        var count=number(value.count), seconds=duration(value.time);
        if(count!==null && Number.isSafeInteger(count)&&seconds!==null){serverMeta={count:count,seconds:seconds};}
        statsDirty=true;
    }
    function onQueueChange(){statsDirty=true;cycleDirty=true;}
    function attach() {
        var next = window.socket;
        if (sock === next) return;
        if (sock) Object.keys(handlers).forEach(function(name){try { if (typeof sock.off === 'function') sock.off(name,handlers[name]); else if (typeof sock.removeListener === 'function') sock.removeListener(name,handlers[name]); } catch (_) {}});
        sock = next; onDisconnect(); handlers = {};
        if (!sock || typeof sock.on !== 'function') return;
        handlers = {mediaUpdate:onMedia,changeMedia:onChange,setCurrent:onCurrent,disconnect:onDisconnect,connect:onDisconnect,setPlaylistMeta:onPlaylistMeta,playlist:onQueueChange,queue:onQueueChange,delete:onQueueChange,moveVideo:onQueueChange};
        Object.keys(handlers).forEach(function(name){sock.on(name,handlers[name]);});
    }
    function readStats(queue,now) {
        if(statsQueue!==queue){
            if(queueObserver){queueObserver.disconnect();queueObserver=null;}
            statsQueue=queue;statsDirty=true;statsCache=null;lastStatsAt=0;
            if(queue && typeof window.MutationObserver==='function'){
                queueObserver=new window.MutationObserver(onQueueChange);
                queueObserver.observe(queue,{childList:true});
            }
        }
        // Bound full playlist scans even during very large shuffles.
        if(statsCache && statsCache.count!==null && now-lastStatsAt<5000)return statsCache;
        if(statsCache && statsCache.count!==null && !statsDirty && now-lastStatsAt<30000)return statsCache;
        var count=0, seconds=0, unknown=0;
        if(queue)for(var row=queue.firstElementChild;row;row=row.nextElementSibling){
            if(!row.matches('li.queue_entry'))continue;
            count++;
            var m=data(row,'media')||{};
            if(m.media&&!m.id)m=m.media;
            var len=mediaLength(m);
            if(len===null)unknown++;else seconds+=len;
        }
        // Use all locally visible entries; use official count if supplied and larger (e.g. a hidden queue).
        // A server duration is only used when it is a positive value; never invent unknown lengths.
        if(serverMeta && (serverMeta.count>count || (serverMeta.count===count && unknown>0))){
            statsCache={count:serverMeta.count,seconds:serverMeta.seconds>0?serverMeta.seconds:null,unknown:unknown,source:'Server playlist metadata',known:false};
        }else if(queue && (count>0 || (serverMeta && serverMeta.count===0))){
            statsCache={count:count,seconds:unknown===count&&count>0?null:seconds,unknown:unknown,source:'Visible playlist',known:unknown===0};
        }else statsCache={count:null,seconds:null,unknown:null,source:'Unavailable',known:false};
        lastStatsAt=now;statsDirty=false;return statsCache;
    }
    function broadcastClock(s, now) {
        if (s.transition || !s.current || !s.uid || (sock && sock.connected === false)) return null;
        var current = s.current;
        if (pending && now - pending.at <= 3000) {
            var p = pending;
            // Only bind server timing to an identified media item in the current queue.
            if (matches(current,p) && (!p.uid || p.uid === s.uid)) {
                anchor = {uid:s.uid,id:p.id,type:p.type,pos:p.pos,paused:p.paused,length:p.length,at:p.at};
                pending = null;
            }
        } else pending = null;
        if (anchor && anchor.uid === s.uid && matches(current,anchor) && now-anchor.at <= 30000) {
            return {pos:anchor.pos + (anchor.paused ? 0 : Math.max(0,(now-anchor.at)/1000)),paused:anchor.paused,length:current.length || anchor.length,source:'Broadcast sync'};
        }
        // Read-only fallback for a loaded and identity-matched player; no seek, play, pause or network request.
        var player = window.PLAYER;
        if (now - activeSince < 1500 || !player || !matches(current,{id:string(player.mediaId || player.id),type:string(player.mediaType || player.type)})) return null;
        var native = document.querySelector('#videowrap video, #videowrap audio');
        var pos = null, paused, length = current.length || duration(player.mediaLength);
        if (native && native.readyState >= 1 && !native.error) {
            pos = number(native.currentTime); paused = native.paused;
            if (Number.isFinite(native.duration) && native.duration > 0) length = native.duration;
        } else {
            try {
                if (typeof player.getTime === 'function' && player.getTime.length === 0) pos = number(player.getTime());
                if (typeof player.isPaused === 'function' && player.isPaused.length === 0) paused = player.isPaused();
            } catch (_) { return null; }
        }
        if (pos === null || typeof paused !== 'boolean') return null;
        return {pos:pos,paused:paused,length:length,source:'Player estimate'};
    }
    function durationLabel(seconds,lowerBound) {
        var mins=Math.max(0,lowerBound?Math.floor(seconds/60):Math.ceil(seconds/60)), days=Math.floor(mins/1440),hours=Math.floor(mins/60)%24;
        return (days?fmtNum.format(days)+'d ':'')+(hours||days?hours+'h ':'')+(mins%60)+'m';
    }
    function cycleStatus(s,c,stats,now) {
        var tail=tailRuntime(s,now);
        if(c&&c.length>0&&tail){
            var remaining=Math.max(0,c.length-c.pos)+tail.seconds;
            var partial=stats.source==='Server playlist metadata';
            return {seconds:remaining,unknown:tail.unknown,value:(tail.unknown||partial?'≥ ':'')+durationLabel(remaining,!!(tail.unknown||partial)),
                note:partial?'Known visible queue runtime':tail.unknown?'Known remaining runtime • '+tail.unknown+' untimed':c.paused?'Paused • remaining runtime':'Est. runtime to queue end',source:'Current media plus following entries'};
        }
        if(stats.seconds!==null)return {seconds:stats.seconds,unknown:stats.unknown,value:durationLabel(stats.seconds),note:stats.known?'Total cycle • remaining pending':stats.source==='Server playlist metadata'?'Reported total • remaining pending':'Known total • remaining pending',source:stats.source};
        return {seconds:null,unknown:null,value:'—',note:'Cycle timing pending',source:'Unavailable'};
    }
    function roomFromHref(href) {
        try {
            var u=new URL(href,window.location.origin);
            if(!/^https?:$/.test(u.protocol)||!['cytu.be','www.cytu.be'].includes(u.hostname.toLowerCase()))return null;
            var m=/^\/r\/([^/?#]+)\/?$/.exec(u.pathname);
            if(!m)return null;
            var room=decodeURIComponent(m[1]);
            return /^[a-zA-Z0-9_-]+$/.test(room)?room:null;
        }catch(_){return null;}
    }
    function catalog() {
        return catalogCache;
    }
    function cleanDirectoryTitle(value){
        if(typeof value!=='string')return null;
        var title=value.replace(/\s+/g,' ').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,'').trim();
        if(!title||/^(?:[-–—]+|n\/a|not available|none|nothing playing|no media|unknown)$/i.test(title))return null;
        if(title.length>4096)return null;
        return title;
    }
    function parseDirectory(html) {
        if(typeof html!=='string'||html.length>3000000)throw Error('Invalid directory response');
        // Parse only detached markup; never inject directory HTML or titles into the page.
        var doc=new DOMParser().parseFromString(html,'text/html');
        var tables=Array.from(doc.querySelectorAll('table')), found=null, roomCol=-1,countCol=-1,titleCol=-1,headerIndex=-1;
        for(var table of tables){
            var rows=Array.from(table.rows||[]);
            for(var i=0;i<Math.min(rows.length,4);i++){
                var names=Array.from(rows[i].cells||[]).map(function(cell){return String(cell.textContent||'').trim().replace(/\s+/g,' ').toLowerCase();});
                var rc=names.indexOf('channel'),cc=names.findIndex(function(n){return /^(?:# *|number of )?(?:connected|connected users|users connected|viewers connected)$/.test(n);});
                if(rc>=0&&cc>=0&&rc!==cc){found=rows;roomCol=rc;countCol=cc;titleCol=names.indexOf('now playing');headerIndex=i;break;}
            }
            if(found)break;
        }
        if(!found)throw Error('Public channel count table not found');
        var rooms=new Map(),titleConflicts=new Set(),dataRows=0;
        for(var i=headerIndex+1;i<found.length;i++){
            var cells=found[i].cells;
            if(!cells||cells.length<=Math.max(roomCol,countCol))continue;
            var a=cells[roomCol].querySelector('a[href]');
            if(!a)continue;
            var room=roomFromHref(a.getAttribute('href'));
            if(!room)continue;
            dataRows++;
            var raw=String(cells[countCol].textContent||'').trim();
            if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(raw))throw Error('Unexpected connected count');
            var n=Number(raw.replace(/,/g,''));
            if(!Number.isSafeInteger(n)||n<0)throw Error('Invalid connected count');
            var key=room.toLowerCase();
            if(rooms.has(key)&&rooms.get(key).count!==n)throw Error('Conflicting directory counts');
            var old=rooms.get(key),record={room:room,count:n};
            // Only titles explicitly reported in the title column for known DBN rooms.
            if(catalogCache.has(key)&&!titleConflicts.has(key)){
                var title=titleCol>=0&&cells[titleCol]?cleanDirectoryTitle(cells[titleCol].textContent):null;
                if(title&&old&&old.nowPlaying&&title!==old.nowPlaying)titleConflicts.add(key);
                else if(title||old&&old.nowPlaying)record.nowPlaying=title||old.nowPlaying;
            }
            rooms.set(key,record);
        }
        if(!dataRows||!rooms.size)throw Error('Directory data was empty');
        return Array.from(rooms.values());
    }
    function readShared(key) {
        try{return window.localStorage.getItem(key);}catch(_){return null;}
    }
    function writeShared(key,value) {
        try{window.localStorage.setItem(key,value);return true;}catch(_){return false;}
    }
    function validCache(v,now) {
        return !!v&&Number.isFinite(v.at)&&v.at<=now+30000&&now-v.at<=STALE_MS&&Array.isArray(v.rooms)&&v.rooms.length>0&&v.rooms.length<=10000&&v.rooms.every(function(r){return r&&typeof r.room==='string'&&/^[a-zA-Z0-9_-]+$/.test(r.room)&&Number.isSafeInteger(r.count)&&r.count>=0;});
    }
    function matchDbn(cache,members) {
        var matched=new Map();
        cache.rooms.forEach(function(r){
            var key=r.room.toLowerCase(),member=members.get(key);
            if(member&&!matched.has(key))matched.set(key,{room:member.room,name:member.name,count:r.count});
        });
        return matched;
    }
    function rankedRooms(rows) {
        return rows.filter(function(r){return r.count>0;}).sort(function(a,b){return b.count-a.count||a.name.localeCompare(b.name)||a.room.localeCompare(b.room);});
    }
    function validTrendRecord(record,now) {
        if(!record||!Number.isFinite(record.at)||record.at>now+30000||now-record.at>TREND_KEEP_MS||!Array.isArray(record.counts)||record.counts.length>DBN_ROOMS.length)return false;
        var seen=new Set();
        return record.counts.every(function(entry){
            if(!Array.isArray(entry)||entry.length!==2||!catalogCache.has(entry[0])||seen.has(entry[0])||!Number.isSafeInteger(entry[1])||entry[1]<=0)return false;
            seen.add(entry[0]);return true;
        });
    }
    function validAudienceRecord(r,now){
        return !!r&&Number.isFinite(r.at)&&r.at<=now+30000&&now-r.at<=AUD_KEEP_MS&&Number.isSafeInteger(r.total)&&r.total>=0;
    }
    function rememberAudience(now){
        // Add only aggregate totals from actual directory snapshots; import the earlier 12-minute history
        // on upgrade. Shared same-origin storage allows reloads and other DBN tabs to continue the series.
        var raw=readShared(AUD_KEY),shared=[];
        try{if(raw&&raw.length<100000){var parsed=JSON.parse(raw);if(Array.isArray(parsed))shared=parsed.slice(-AUD_MAX_RECORDS);}}catch(_){}
        var combined=new Map();
        audienceHistory.concat(shared).forEach(function(r){if(validAudienceRecord(r,now))combined.set(r.at,r);});
        trendHistory.forEach(function(r){
            var total=r.counts.reduce(function(sum,entry){return sum+entry[1];},0);
            var reading={at:r.at,total:total};
            if(validAudienceRecord(reading,now))combined.set(reading.at,reading);
        });
        audienceHistory=Array.from(combined.values()).sort(function(a,b){return a.at-b.at;}).slice(-AUD_MAX_RECORDS);
        var encoded=JSON.stringify(audienceHistory);
        if(encoded!==raw&&(raw||audienceHistory.length))writeShared(AUD_KEY,encoded);
        rememberDailyAudience(now);
    }
    function rememberDailyAudience(now){
        var raw=readShared(DAILY_KEY),shared=[];
        try{if(raw&&raw.length<400000){var parsed=JSON.parse(raw);if(Array.isArray(parsed))shared=parsed.slice(-DAILY_MAX_RECORDS);}}catch(_){}
        var combined=new Map();
        dailyAudienceHistory.concat(shared,audienceHistory).forEach(function(r){
            if(r&&Number.isFinite(r.at)&&r.at<=now+30000&&now-r.at<=DAILY_KEEP_MS&&Number.isSafeInteger(r.total)&&r.total>=0){
                combined.set(r.at,{at:r.at,total:r.total});
            }
        });
        dailyAudienceHistory=Array.from(combined.values()).sort(function(a,b){return a.at-b.at;}).slice(-DAILY_MAX_RECORDS);
        var encoded=JSON.stringify(dailyAudienceHistory);
        if(encoded!==raw&&(raw||dailyAudienceHistory.length))writeShared(DAILY_KEY,encoded);
    }
    function rememberDirectory(cache,now) {
        // History is independent of the directory/lease keys so older script versions cannot erase it.
        // Only append actual timestamped successful snapshots; cross-tab reads are deduplicated.
        if(!validCache(cache,now)||now-cache.at>TREND_KEEP_MS)return;
        var raw=readShared(TREND_KEY),shared=[];
        try{if(raw&&raw.length<300000){var parsed=JSON.parse(raw);if(Array.isArray(parsed))shared=parsed.slice(-TREND_MAX_RECORDS);}}catch(_){}
        var combined=new Map();
        trendHistory.concat(shared).forEach(function(r){if(validTrendRecord(r,now))combined.set(r.at,r);});
        var counts=Array.from(matchDbn(cache,catalogCache).entries()).filter(function(entry){return entry[1].count>0;}).map(function(entry){return [entry[0],entry[1].count];});
        counts.sort(function(a,b){return a[0].localeCompare(b[0]);});
        combined.set(cache.at,{at:cache.at,counts:counts});
        trendHistory=Array.from(combined.values()).sort(function(a,b){return a.at-b.at;}).slice(-TREND_MAX_RECORDS);
        var encoded=JSON.stringify(trendHistory);
        if(encoded!==raw)writeShared(TREND_KEY,encoded);
        rememberAudience(now);
    }
    function baselineFor(at) {
        // Prefer the most recent snapshot at least 5 minutes older. Do not imply a five-minute
        // change from an old or short observation; the normal one-minute sampling has a tolerance.
        for(var i=trendHistory.length-1;i>=0;i--){
            var gap=at-trendHistory[i].at;
            if(gap>=TREND_MS&&gap<=TREND_MAX_GAP_MS)return trendHistory[i];
        }
        return null;
    }
    function adoptCache(now) {
        try{
            var shared=JSON.parse(readShared(NET_KEY)||'null');
            if(validCache(shared,now)&&(!networkCache||shared.at>networkCache.at)){
                networkCache=shared;networkError=false;rememberDirectory(shared,now);
            }
        }catch(_){}
    }
    async function refreshNetwork() {
        var now=Date.now();adoptCache(now);
        // A single valid reading may be confirmed sooner; once a pair exists, return to the one-minute cadence.
        var nextDelay=recentHistory(networkCache)?FRESH_MS:CONFIRM_MS;
        if(networkBusy||now<networkRetryAt||(validCache(networkCache,now)&&now-networkCache.at<nextDelay))return;
        if(!['cytu.be','www.cytu.be'].includes(window.location.hostname)||typeof window.fetch!=='function')return;
        if(document.hidden)return;
        // Shared attempt lease covers slow requests and failure cooldown across all tabs.
        // Do not copy another tab's temporary lease into the local retry timer: success can shorten it.
        var lease=Number(readShared(LEASE_KEY)||0);
        if(Number.isFinite(lease)&&lease>now&&lease<now+FRESH_MS+60000)return;
        var claimedLease=String(now+FRESH_MS);
        writeShared(LEASE_KEY,claimedLease);
        networkBusy=true;networkRetryAt=now+FRESH_MS;
        var controller=typeof AbortController==='function'?new AbortController():null;
        var timeout=controller?window.setTimeout(function(){controller.abort();},12000):null;
        try{
            var resp=await window.fetch(window.location.origin+'/',{method:'GET',credentials:'omit',cache:'no-store',signal:controller?controller.signal:undefined});
            if(!resp.ok)throw Error('Directory HTTP '+resp.status);
            // Never re-label an explicitly aged CDN response as a new on-time sample.
            var age=resp.headers&&typeof resp.headers.get==='function'?resp.headers.get('Age'):null;
            if(age!==null && age!==undefined && Number(age)*1000>FRESH_MS)throw Error('Directory response is cached too long');
            var rooms=parseDirectory(await resp.text()),at=Date.now();
            adoptCache(at);
            var old=networkCache,previous=null;
            if(validCache(old,at)&&at-old.at>=CONFIRM_MS&&at-old.at<=HISTORY_MAX_GAP){
                previous={at:old.at,active:old.rooms.filter(function(r){return r.count>0&&catalogCache.has(r.room.toLowerCase());}).map(function(r){return r.room.toLowerCase();})};
            }
            var titleAge=age===null||age===undefined?0:Number(age);
            var titlesAt=Number.isFinite(titleAge)&&titleAge>=0&&titleAge*1000<=FRESH_MS&&rooms.some(function(r){return !!r.nowPlaying;})?at-Math.floor(titleAge*1000):null;
            networkCache={at:at,rooms:rooms,previous:previous,titlesAt:titlesAt};networkError=false;
            writeShared(NET_KEY,JSON.stringify(networkCache));
            rememberDirectory(networkCache,at);
            // Shorten only our own lease after a successful first reading. Subsequent paired readings
            // use the ordinary one-minute interval; failed requests never get a fast retry.
            var delay=recentHistory(networkCache)?FRESH_MS:CONFIRM_MS;
            networkRetryAt=at+delay;
            if(readShared(LEASE_KEY)===claimedLease)writeShared(LEASE_KEY,String(networkRetryAt));
        }catch(_){
            networkError=true; // No fake zero or invented rankings when the public directory is unavailable.
        }finally{
            if(timeout!==null)window.clearTimeout(timeout);
            networkBusy=false;
        }
    }
    function recentHistory(cache) {
        var p=cache&&cache.previous;
        return !!p&&Number.isFinite(p.at)&&cache.at-p.at>=CONFIRM_MS&&cache.at-p.at<=HISTORY_MAX_GAP&&
            Array.isArray(p.active)&&p.active.length<=DBN_ROOMS.length&&p.active.every(function(k){return typeof k==='string'&&catalogCache.has(k);});
    }
    function shuffled(list) {
        var result=list.slice();
        for(var i=result.length-1;i>0;i--){
            var j=Math.floor(Math.random()*(i+1)),tmp=result[i];result[i]=result[j];result[j]=tmp;
        }
        return result;
    }
    function selectSpotlights(members,matched,at,previous) {
        var current=string((window.CHANNEL&&window.CHANNEL.name)||roomFromHref(window.location.pathname)).toLowerCase();
        if(spotlightAt===at&&spotlightRoom===current)return spotlightPicks;
        var previouslyActive=new Set(previous.active);
        var pool=Array.from(members.entries()).filter(function(entry){
            var r=matched.get(entry[0]);
            return (!r||r.count===0)&&!previouslyActive.has(entry[0])&&entry[0]!==current;
        }).map(function(entry){return {room:entry[1].room,name:entry[1].name,count:0};});
        var prior=new Set(spotlightPicks.map(function(r){return r.room.toLowerCase();}));
        var rotate=spotlightRotatedAt===null||at-spotlightRotatedAt>=ROTATE_MS;
        var keep=rotate?[]:spotlightPicks.filter(function(r){return pool.some(function(p){return p.room.toLowerCase()===r.room.toLowerCase();});});
        var kept=new Set(keep.map(function(r){return r.room.toLowerCase();}));
        var available=pool.filter(function(r){return !kept.has(r.room.toLowerCase());});
        var fresh=shuffled(available.filter(function(r){return !prior.has(r.room.toLowerCase());}));
        var repeat=shuffled(available.filter(function(r){return prior.has(r.room.toLowerCase());}));
        spotlightPicks=keep.concat(fresh,repeat).slice(0,3);
        if(rotate)spotlightRotatedAt=at;
        spotlightAt=at;spotlightRoom=current;
        return spotlightPicks;
    }
    function selectGems(active,top,at) {
        var current=string((window.CHANNEL&&window.CHANNEL.name)||roomFromHref(window.location.pathname)).toLowerCase();
        if(gemsAt===at&&gemsRoom===current)return gemPicks;
        var excluded=new Set(top.map(function(r){return r.room.toLowerCase();}));
        var pool=active.filter(function(r){var key=r.room.toLowerCase();return r.count>=1&&r.count<=3&&key!==current&&!excluded.has(key);});
        var poolByRoom=new Map(pool.map(function(r){return [r.room.toLowerCase(),r];}));
        var prior=new Set(gemPicks.map(function(r){return r.room.toLowerCase();}));
        var rotate=gemsRotatedAt===null||at-gemsRotatedAt>=ROTATE_MS;
        // Keep qualifying selections between rotations, but always use the current reading/count.
        var keep=rotate?[]:gemPicks.map(function(r){return poolByRoom.get(r.room.toLowerCase());}).filter(Boolean);
        var kept=new Set(keep.map(function(r){return r.room.toLowerCase();}));
        var available=pool.filter(function(r){return !kept.has(r.room.toLowerCase());});
        // Prefer rooms not in the previous selection; allow repeats only if the eligible pool is small.
        var fresh=shuffled(available.filter(function(r){return !prior.has(r.room.toLowerCase());}));
        var repeat=shuffled(available.filter(function(r){return prior.has(r.room.toLowerCase());}));
        gemPicks=keep.concat(fresh,repeat).slice(0,3);
        if(gemPicks.length===0)gemsRotatedAt=null;
        else if(rotate)gemsRotatedAt=at;
        gemsAt=at;gemsRoom=current;
        return gemPicks;
    }
    function currentChannelRanking(members,active,matched,oldRanks,baseline,fresh){
        var key=string((window.CHANNEL&&window.CHANNEL.name)||roomFromHref(window.location.pathname)).toLowerCase();
        var member=members.get(key);
        var result={room:member?member.room:key,name:member?member.name:key,catalogSize:members.size,rank:null,count:null,previousRank:null,rankChange:null,movement:'pending',status:member?'waiting':'outside-roster'};
        if(!member||!fresh)return result;
        var index=active.findIndex(function(r){return r.room.toLowerCase()===key;});
        var room=matched.get(key);
        result.count=room?room.count:null;
        if(index<0){result.status='unranked';return result;}
        result.status='ranked';result.rank=index+1;
        if(!baseline)return result;
        var previousRank=oldRanks.get(key)||null;
        result.previousRank=previousRank;
        result.rankChange=previousRank===null?null:previousRank-result.rank;
        result.movement=previousRank===null?'new':result.rankChange>0?'up':result.rankChange<0?'down':'same';
        return result;
    }
    function networkStatus(now) {
        var members=catalog(now);
        if(!validCache(networkCache,now)||!members.size)return {available:false,members:members.size,listed:null,active:null,total:null,currentRank:currentChannelRanking(members,[],new Map(),new Map(),null,false),top:[],spotlights:[],gems:[],gemsReady:false,at:null,stale:false,spotlightReady:false,previousAt:null,momentum:null,rising:null,trendAt:null,trendWindowMs:null};
        var matched=matchDbn(networkCache,members);
        var all=Array.from(matched.values()),total=all.reduce(function(sum,r){return sum+r.count;},0);
        var active=rankedRooms(all);
        var stale=now-networkCache.at>=SPOT_MAX_AGE;
        var baseline=!stale&&!networkError?baselineFor(networkCache.at):null;
        var oldRanks=new Map(),momentum=null,rising=null;
        if(baseline){
            var oldRows=baseline.counts.map(function(entry){var member=members.get(entry[0]);return {room:member.room,name:member.name,count:entry[1]};});
            oldRows=rankedRooms(oldRows);
            oldRows.forEach(function(r,i){oldRanks.set(r.room.toLowerCase(),i+1);});
            momentum=total-oldRows.reduce(function(sum,r){return sum+r.count;},0);
            var previousCounts=new Map(baseline.counts);
            // Compare absolute viewer gains across ALL DBN channels, not rank changes or percentages.
            // Public roster rooms absent from the earlier snapshot have zero reported connected users.
            // active is already sorted by current viewers, then room name, making equal gains deterministic.
            active.forEach(function(r){
                var before=previousCounts.get(r.room.toLowerCase())||0;
                var gain=r.count-before;
                if(gain>0&&(!rising||gain>rising.gain))rising={room:r.room,name:r.name,count:r.count,previousCount:before,gain:gain};
            });
        }
        var top=active.slice(0,10).map(function(r,i){
            var previousRank=baseline?(oldRanks.get(r.room.toLowerCase())||null):null;
            return {room:r.room,name:r.name,count:r.count,rank:i+1,previousRank:previousRank,
                rankChange:baseline&&previousRank!==null?previousRank-(i+1):null,
                movement:!baseline?'pending':previousRank===null||previousRank>10?'new':previousRank>i+1?'up':previousRank<i+1?'down':'same'};
        });
        var ready=!stale&&!networkError&&recentHistory(networkCache);
        var spotlights=ready?selectSpotlights(members,matched,networkCache.at,networkCache.previous):[];
        // Unlike inactive rooms, a positive listed count is directly supported by a single fresh snapshot.
        var gemsReady=!stale&&!networkError;
        var gems=gemsReady?selectGems(active,top,networkCache.at):[];
        var currentRank=currentChannelRanking(members,active,matched,oldRanks,baseline,gemsReady);
        var sharedBaseline=!stale&&!networkError?sharedAudienceBaseline(networkCache.at,now):null;
        var audienceBaselineAt=sharedBaseline?sharedBaseline.at:baseline?baseline.at:null;
        if(sharedBaseline)momentum=total-sharedBaseline.total;
        return {audienceBaselineAt:audienceBaselineAt,audienceTrendWindowMs:audienceBaselineAt===null?null:networkCache.at-audienceBaselineAt,audienceTrendSource:sharedBaseline?'shared':baseline?'local':null,available:true,members:members.size,listed:all.length,active:active.length,total:total,currentRank:currentRank,top:top,spotlights:spotlights,gems:gems,gemsReady:gemsReady,at:networkCache.at,stale:stale,spotlightReady:ready,previousAt:recentHistory(networkCache)?networkCache.previous.at:null,momentum:momentum,rising:rising,trendAt:baseline?baseline.at:null,trendWindowMs:baseline?networkCache.at-baseline.at:null};
    }
    // V232: read-only banner audience badges from the already collected public directory.
    // No room joins, network calls, animation changes, or extra timers.
    var BANNER_BADGE_SELECTOR='#motd .motd-banners .column a[href]';
    var lastBannerScan=-Infinity,lastBannerMotd=null,lastBannerSnapshot=null,lastBannerFresh=null,lastBannerConfirmed=null,lastBannerTitlesFresh=null;
    var bannerStats={active:0,inactive:0,pending:0,banners:0,uniqueRooms:0,updatedAt:null};
    function bannerRoomFromHref(raw){
        if(typeof raw!=='string'||!raw.trim())return null;
        raw=raw.trim();
        // Existing MOTD uses both bare room IDs and /r/ or absolute CyTube links.
        // Never turn an external link, fragment, or unrelated path into a DBN room.
        var bare=/^([a-zA-Z0-9_-]+)\/?(?:[?#].*)?$/.exec(raw);
        var room=bare?bare[1]:roomFromHref(raw);
        var key=room?room.toLowerCase():null;
        return key&&catalogCache.has(key)?key:null;
    }
    // V233: share the already validated local directory snapshot with the search module.
    var publishedSearchSnapshot=null,publishedSearchKey=null,publishedSearchReceiver=null;
    function publishLiveSearchAudience(network,fresh,confirmed,matched,previousActive,titlesFresh){
        var receiver=window.__DBNLiveSearchAudienceV233;
        if(typeof receiver!=='function')return;
        var state=fresh?'fresh':networkError||network.available?'unavailable':'pending';
        var key=state+'|'+confirmed+'|'+titlesFresh;
        if(receiver===publishedSearchReceiver&&networkCache===publishedSearchSnapshot&&key===publishedSearchKey)return;
        var entries=[],titles=[];
        if(fresh){
            catalogCache.forEach(function(member,room){
                var item=matched.get(room);
                if(item&&item.count>0)entries.push([room,item.count]);
                else if(confirmed&&!previousActive.has(room))entries.push([room,0]);
            });
        }
        if(titlesFresh){
            var seen=new Map(),conflicts=new Set();
            networkCache.rooms.forEach(function(row){
                var room=row.room.toLowerCase(),title=catalogCache.has(room)?cleanDirectoryTitle(row.nowPlaying):null;
                if(!title||conflicts.has(room))return;
                if(seen.has(room)&&seen.get(room)!==title){seen.delete(room);conflicts.add(room);}
                else seen.set(room,title);
            });
            titles=Array.from(seen.entries());
        }
        try{
            receiver({state:state,at:fresh?networkCache.at:null,confirmed:confirmed,entries:entries,titles:titles,titlesAt:titles.length?networkCache.titlesAt:null});
            publishedSearchReceiver=receiver;publishedSearchSnapshot=networkCache;publishedSearchKey=key;
        }catch(error){console.warn('[DBN V233] Search audience bridge failed:',error);}
    }
    function renderBannerViewerBadges(network,now){
        var motd=document.getElementById('motd');
        if(!motd||typeof document.querySelectorAll!=='function')return;
        // A snapshot containing no DBN matches is not evidence that all DBN rooms are empty.
        var fresh=!!(network.available&&!network.stale&&!networkError&&networkCache&&network.listed>0);
        var confirmed=!!(fresh&&network.spotlightReady&&networkCache.previous.active.length>0);
        var titlesFresh=!!(fresh&&Number.isSafeInteger(networkCache.titlesAt)&&networkCache.titlesAt>=0&&networkCache.titlesAt<=networkCache.at&&networkCache.at-networkCache.titlesAt<=FRESH_MS&&now-networkCache.titlesAt<SPOT_MAX_AGE);
        if(motd===lastBannerMotd&&networkCache===lastBannerSnapshot&&fresh===lastBannerFresh&&confirmed===lastBannerConfirmed&&titlesFresh===lastBannerTitlesFresh&&now-lastBannerScan<5000)return;
        lastBannerMotd=motd;lastBannerSnapshot=networkCache;lastBannerFresh=fresh;lastBannerConfirmed=confirmed;lastBannerTitlesFresh=titlesFresh;lastBannerScan=now;
        var matched=fresh?matchDbn(networkCache,catalogCache):new Map();
        var previousActive=confirmed?new Set(networkCache.previous.active):null;
        publishLiveSearchAudience(network,fresh,confirmed,matched,previousActive,titlesFresh);
        var unique=new Set(),stats={active:0,inactive:0,pending:0,banners:0,uniqueRooms:0,updatedAt:fresh?networkCache.at:null};
        document.querySelectorAll(BANNER_BADGE_SELECTOR).forEach(function(link){
            var key=bannerRoomFromHref(link.getAttribute('href'));
            var image=link.querySelector('img');
            var badge=link.querySelector('.dbn232-viewer-badge');
            if(!key||!image){
                if(badge)setHidden(badge,true);
                if(link.getAttribute('data-dbn232-badge-host')==='true')setAttr(link,'data-dbn232-badge-host','false');
                return;
            }
            unique.add(key);stats.banners++;
            var entry=matched.get(key);
            var positive=fresh&&entry&&entry.count>0;
            // Unlisted/missing is not a verified zero. Require a known public DBN member,
            // a second fresh snapshot, and no viewers reported in either check.
            var inactive=fresh&&confirmed&&!positive&&!previousActive.has(key);
            var loaded=image.complete!==false&&!(image.complete===true&&image.naturalWidth===0);
            if(!loaded||!positive&&!inactive){
                stats.pending++;
                if(badge)setHidden(badge,true);
                return;
            }
            var state=positive?'active':'inactive';
            var label=positive?fmtNum.format(entry.count)+(entry.count===1?' viewer':' viewers'):'0 reported';
            var description=positive?fmtNum.format(entry.count)+(entry.count===1?' viewer':' viewers')+' reported in the latest public directory check.':'No viewers reported in the last two public directory checks; not a guaranteed live zero.';
            // Create each actual/cloned badge once. Existing carousel clones may already
            // contain one, so locate and reuse that element rather than duplicating it.
            if(!badge){
                badge=el('span','dbn232-viewer-badge','',link);
                badge.setAttribute('role','img');
            }
            setAttr(link,'data-dbn232-badge-host','true');
            // Attribute-driven label avoids text-node mutations and legacy carousel/search observers.
            setAttr(badge,'data-count-label',label);
            setAttr(badge,'data-state',state);
            setAttr(badge,'aria-label',description);
            setHidden(badge,false);
            stats[state]++;
        });
        stats.uniqueRooms=unique.size;bannerStats=stats;
    }
    function audienceGraphData(now){
        var isShared=sharedHistoryFresh(now);
        var series=isShared?sharedAudience:historyWindowMs===DAILY_WINDOW_MS?dailyAudienceHistory:audienceHistory;
        if(!series.length)return null;
        var last=series[series.length-1];
        // Anchor to the last real sample, and never pretend expired history is a current window.
        if(now-last.at>historyWindowMs||last.at>now+30000)return null;
        if(audienceGraphSource===series&&graphCacheWindowMs===historyWindowMs)return audienceGraphCache;
        var cutoff=last.at-historyWindowMs;
        var samples=series.filter(function(r){return r.at>=cutoff&&r.at<=last.at;});
        if(!samples.length)return null;
        var span=last.at-samples[0].at,domain=Math.max(60000,Math.min(historyWindowMs,last.at-series[0].at));
        var totals=samples.map(function(r){return r.total;});
        var low=Math.min.apply(null,totals),peak=Math.max.apply(null,totals);
        var average=Math.round(totals.reduce(function(sum,n){return sum+n;},0)/totals.length);
        // A visible vertical scale and a minimum margin keep tiny count changes in context.
        var pad=Math.max(5,Math.ceil(peak*.025),Math.ceil((peak-low)*.12));
        var yLow=Math.max(0,low-pad),yHigh=peak+pad;
        // Three whole-viewer grid ticks with a symmetric midpoint.
        if((yHigh-yLow)%2!==0)yHigh++;
        var yMid=(yLow+yHigh)/2;
        var start=last.at-domain,commands=[],dots=[],points=[],peakPoint=null,gaps=false;
        samples.forEach(function(r,i){
            var x=4+472*(r.at-start)/domain,y=71-66*(r.total-yLow)/(yHigh-yLow);
            var point=x.toFixed(2)+' '+y.toFixed(2);
            var reading={at:r.at,total:r.total,x:x,y:y};points.push(reading);
            if(r.total===peak)peakPoint=reading;
            var breakLine=i===0||r.at-samples[i-1].at>AUD_GAP_MS;
            if(i>0&&breakLine)gaps=true;
            commands.push((breakLine?'M':'L')+point);
            // Mark isolated samples, latest point, and each point in short histories; never connect outages.
            if(samples.length<=20||i===samples.length-1||(breakLine&&(i===samples.length-1||samples[i+1].at-r.at>AUD_GAP_MS)))dots.push('M'+point+' h0.1');
        });
        // Grid ticks correspond to the actual plotted time domain (not the request time).
        // Include the calendar date when the domain crosses midnight, including a full 24h chart.
        var timeOptions={hour:'numeric',minute:'2-digit',hour12:true};
        var dateOptions={month:'numeric',day:'numeric'};
        var spansDays=new Date(start).toDateString()!==new Date(last.at).toDateString();
        var axisTimes=Array.from({length:5},function(_,i){return start+domain*i/4;});
        var axisLabels=axisTimes.map(function(at){
            var d=new Date(at);
            return (spansDays?d.toLocaleDateString([],dateOptions)+' ':'')+d.toLocaleTimeString([],timeOptions);
        });
        var axisTitles=axisTimes.map(function(at){return new Date(at).toLocaleString([],{year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit',hour12:true,timeZoneName:'short'});});
        audienceGraphSource=series;graphCacheWindowMs=historyWindowMs;
        audienceGraphCache={points:points,peakPoint:peakPoint,axisTimes:axisTimes,axisLabels:axisLabels,axisTitles:axisTitles,yMid:yMid,source:isShared?'shared':'local',samples:samples.length,firstAt:samples[0].at,lastAt:last.at,spanMs:span,domainMs:domain,low:low,peak:peak,average:average,latest:last.total,yMin:yLow,yMax:yHigh,path:commands.join(' '),dots:dots.join(' '),gaps:gaps};
        return audienceGraphCache;
    }
    // V231: inspect only actual cached readings. No interpolation, fetches, or layout changes.
    var inspectionData=null,inspectionAt=null,inspectionIndex=-1,inspectionMode=null,inspectionTouch=null;
    function inspectionPointPath(point){return 'M'+point.x.toFixed(2)+' '+point.y.toFixed(2)+' h0.1';}
    function nearestInspectionIndex(at,data){
        if(!data||!data.points.length)return -1;
        var points=data.points,lo=0,hi=points.length-1;
        while(lo<hi){var mid=(lo+hi)>>1;if(points[mid].at<at)lo=mid+1;else hi=mid;}
        return lo>0&&at-points[lo-1].at<points[lo].at-at?lo-1:lo;
    }
    function clearHistoryInspection(){
        inspectionAt=null;inspectionIndex=-1;inspectionMode=null;
        if(!fields||!fields.historyTip)return;
        setAttr(fields.historyGuide,'d','');setAttr(fields.historySelectDot,'d','');
        setHidden(fields.historyTip,true);set(fields.historyAnnouncement,'');
        setAttr(fields.historyPlot,'aria-describedby','');
    }
    function inspectionTime(at){
        var d=new Date(at);
        return d.toLocaleDateString([],{month:'short',day:'numeric'})+' · '+d.toLocaleTimeString([],{hour:'numeric',minute:'2-digit',second:'2-digit',hour12:true});
    }
    function intervalLabel(ms){
        var seconds=Math.max(1,Math.round(ms/1000));
        return seconds<60?seconds+'s':seconds<3600?Math.round(seconds/60)+'m':(Math.round(seconds/360)/10)+'h';
    }
    function positionInspectionTip(point){
        var plot=fields.historyPlot;
        if(typeof plot.getBoundingClientRect!=='function')return;
        var width=plot.getBoundingClientRect().width;
        if(!Number.isFinite(width)||width<=0)return;
        var tipWidth=Math.min(184,width),x=point.x/480*width;
        var left=x+9+tipWidth<=width?x+9:x-9-tipWidth;
        left=Math.max(0,Math.min(width-tipWidth,left));
        setAttr(fields.historyTip,'style','--dbn231-tip-left:'+Math.round(left)+'px');
    }
    function showHistoryInspection(index,mode){
        var data=inspectionData;
        if(!data||index<0||index>=data.points.length)return false;
        var point=data.points[index],prev=index>0?data.points[index-1]:null;
        inspectionIndex=index;inspectionAt=point.at;inspectionMode=mode;
        var value=fmtNum.format(point.total)+' connected',time=inspectionTime(point.at);
        var direction='pending',change='First reading in view';
        if(prev){
            var diff=point.total-prev.total,elapsed=point.at-prev.at;
            direction=diff>0?'up':diff<0?'down':'same';
            change=(diff>0?'▲ +'+fmtNum.format(diff):diff<0?'▼ −'+fmtNum.format(-diff):'— No change')+
                (diff===0?'':Math.abs(diff)===1?' viewer':' viewers')+' · '+(elapsed>AUD_GAP_MS?intervalLabel(elapsed)+' gap':'vs '+intervalLabel(elapsed)+' ago');
        }
        set(fields.historyTipValue,value);set(fields.historyTipTime,time);set(fields.historyTipDelta,change);
        setAttr(fields.historyTipDelta,'data-direction',direction);
        setHidden(fields.historyTipPeak,point.total!==data.peak);
        setAttr(fields.historyTipTime,'title',new Date(point.at).toLocaleString([],{year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit',hour12:true,timeZoneName:'short'}));
        setAttr(fields.historyTipDelta,'title',prev?'Change from the previous recorded reading at '+inspectionTime(prev.at)+(point.at-prev.at>AUD_GAP_MS?'; no readings in the collection gap.':'.'):'No earlier reading in the displayed window.');
        setAttr(fields.historyGuide,'d','M'+point.x.toFixed(2)+' 5 V71');setAttr(fields.historySelectDot,'d',inspectionPointPath(point));
        setHidden(fields.historyTip,false);positionInspectionTip(point);
        setAttr(fields.historyPlot,'aria-describedby',fields.historyTip.id);
        if(mode==='keyboard')set(fields.historyAnnouncement,value+' at '+time+'. '+change+(point.total===data.peak?'. Peak reading.':''));
        else set(fields.historyAnnouncement,'');
        return true;
    }
    function inspectAtPointer(event,mode){
        var data=inspectionData,plot=fields.historyPlot;
        if(!data||!data.points.length||typeof plot.getBoundingClientRect!=='function')return;
        var rect=plot.getBoundingClientRect();
        if(!rect.width||!Number.isFinite(event.clientX))return;
        var x=(event.clientX-rect.left)*480/rect.width;
        var fraction=Math.max(0,Math.min(1,(x-4)/472));
        var at=data.lastAt-data.domainMs+data.domainMs*fraction;
        var i=nearestInspectionIndex(at,data);
        if(mode==='pinned'&&inspectionMode==='pinned'&&inspectionAt===data.points[i].at){clearHistoryInspection();return;}
        showHistoryInspection(i,mode);
    }
    function updateHistoryInspection(data){
        var peak=data&&data.peakPoint;
        // A gold diamond identifies the most recent occurrence of the highest displayed reading.
        var d=peak?'M'+peak.x.toFixed(2)+' '+(peak.y-3.4).toFixed(2)+' l3.4 3.4 -3.4 3.4 -3.4 -3.4 Z':'';
        setAttr(fields.historyPeakMarker,'d',d);
        setAttr(fields.historyStats[0],'title',peak?'Peak of the displayed history: '+fmtNum.format(peak.total)+' connected at '+inspectionTime(peak.at)+'. Gold diamond marks the most recent tied peak.':'No audience peak recorded in this window.');
        if(data===inspectionData)return;
        var priorData=inspectionData;inspectionData=data;
        if(inspectionAt===null)return;
        if(!data||(priorData&&priorData.source!==data.source)){clearHistoryInspection();return;}
        var i=nearestInspectionIndex(inspectionAt,data);
        // Retain only an exact recorded timestamp. Never silently relocate a pinned tooltip.
        if(i<0||data.points[i].at!==inspectionAt){clearHistoryInspection();return;}
        showHistoryInspection(i,inspectionMode);
    }
    function wireHistoryInspection(plot){
        plot.setAttribute('tabindex','0');plot.setAttribute('role','group');
        plot.setAttribute('aria-label','Inspect network audience history. Hover or tap a reading. Use left and right arrow keys, Home, End, or Escape.');
        plot.onpointermove=function(e){
            if(e.pointerType==='touch'){
                if(inspectionTouch&&e.pointerId===inspectionTouch.id&&(Math.abs(e.clientX-inspectionTouch.x)>10||Math.abs(e.clientY-inspectionTouch.y)>10))inspectionTouch.moved=true;
                return;
            }
            inspectAtPointer(e,'hover');
        };
        plot.onpointerleave=function(e){if(e.pointerType!=='touch'&&inspectionMode==='hover')clearHistoryInspection();};
        plot.onpointerdown=function(e){
            if(e.pointerType==='touch')inspectionTouch={id:e.pointerId,x:e.clientX,y:e.clientY,moved:false};
        };
        plot.onpointerup=function(e){
            if(e.pointerType==='touch'){
                var t=inspectionTouch;inspectionTouch=null;
                if(t&&t.id===e.pointerId&&!t.moved&&Math.abs(e.clientX-t.x)<=10&&Math.abs(e.clientY-t.y)<=10)inspectAtPointer(e,'pinned');
            }else inspectAtPointer(e,'hover');
        };
        plot.onpointercancel=function(){inspectionTouch=null;};
        plot.onfocus=function(){
            if(!inspectionTouch&&inspectionAt===null&&inspectionData)showHistoryInspection(inspectionData.points.length-1,'keyboard');
        };
        plot.onblur=function(){if(inspectionMode==='keyboard')clearHistoryInspection();};
        plot.onkeydown=function(e){
            if(e.key==='Escape'){
                if(inspectionAt!==null){clearHistoryInspection();e.preventDefault();}
                return;
            }
            if(!inspectionData||!inspectionData.points.length)return;
            var last=inspectionData.points.length-1,i=inspectionIndex<0?last:inspectionIndex;
            if(e.key==='ArrowLeft')i=Math.max(0,i-1);
            else if(e.key==='ArrowRight')i=Math.min(last,i+1);
            else if(e.key==='Home')i=0;
            else if(e.key==='End')i=last;
            else return;
            e.preventDefault();showHistoryInspection(i,'keyboard');
        };
        if(typeof window.ResizeObserver==='function'){
            var observer=new window.ResizeObserver(function(){
                if(inspectionData&&inspectionIndex>=0)positionInspectionTip(inspectionData.points[inspectionIndex]);
            });
            observer.observe(plot);
        }
        // A pinned mobile reading dismisses on an outside tap; normal vertical scrolling is untouched.
        document.addEventListener('pointerdown',function(e){
            if(inspectionMode==='pinned'&&typeof plot.contains==='function'&&!plot.contains(e.target))clearHistoryInspection();
        },true);
    }
    function dailyPeakData(now){
        // The cutoff follows the actual clock even during an outage or when no new readings arrive.
        // If a sample expires, the next highest remaining sample becomes the peak.
        var cutoff=now-DAILY_WINDOW_MS,first=null,last=null,peak=null,sampleCount=0,gaps=false;
        var isShared=sharedHistoryFresh(now),series=isShared?sharedAudience:dailyAudienceHistory;
        for(var i=0;i<series.length;i++){
            var r=series[i];
            if(r.at<cutoff||r.at>now)continue;
            if(!first)first=r;
            if(last&&r.at-last.at>AUD_GAP_MS)gaps=true;
            last=r;sampleCount++;
            // In a tie, display the most recent real time that the peak was observed.
            if(!peak||r.total>=peak.total)peak=r;
        }
        if(!peak)return null;
        var latestFresh=isShared?sharedHistoryFresh(now):now-last.at<SPOT_MAX_AGE&&!networkError;
        var coversStart=first.at-cutoff<=AUD_GAP_MS;
        var coverage=latestFresh&&coversStart&&!gaps?'complete':gaps||!latestFresh?'partial':'building';
        return {source:isShared?'shared':'local',peak:peak.total,peakAt:peak.at,firstAt:first.at,lastAt:last.at,sampleCount:sampleCount,spanMs:last.at-first.at,windowMs:DAILY_WINDOW_MS,gaps:gaps,coverage:coverage,latestFresh:latestFresh};
    }
    function renderDailyPeak(now){
        var data=dailyPeakData(now);
        var coverage=data?data.coverage:'waiting';
        var status=coverage==='complete'?'Rolling 24h':coverage==='partial'?'Partial history':coverage==='building'?'Building history':'Collecting history';
        set(fields.dailyCoverage,status+(data&&data.source==='shared'?' · Shared':''));setAttr(fields.dailyCoverage,'data-state',coverage);
        set(fields.dailyValue,data?fmtNum.format(data.peak)+' connected':'—');
        var time=data?new Date(data.peakAt).toLocaleDateString([],{month:'short',day:'numeric'})+' · '+new Date(data.peakAt).toLocaleTimeString([],{hour:'numeric',minute:'2-digit',hour12:true}):'Waiting for audience readings';
        set(fields.dailyTime,time);
        var info=data?fmtNum.format(data.sampleCount)+' readings within the past 24 hours. Highest sampled total: '+fmtNum.format(data.peak)+' at '+new Date(data.peakAt).toLocaleString()+'. '+(data.coverage==='complete'?'History spans the rolling window at the usual sampling cadence.':'History is incomplete; the actual peak may have been higher. ')+(data.gaps?'Collection gaps detected. ':'')+(!data.latestFresh?'No recent successful reading. ':'')+'Ties show the most recent observation.':'No available viewer-count readings within the last 24 hours.';
        info=(data&&data.source==='shared'?'Shared Cloudflare readings through '+new Date(data.lastAt).toLocaleString()+'. Browser refreshes about every six minutes; newer samples may exist. ':'This browser’s local history. ')+info;
        setAttr(fields.dailyValue,'title',info);setAttr(fields.dailyTime,'title',info);setAttr(fields.dailyCoverage,'title',info);
        return data;
    }
    function renderAudienceHistory(now){
        var data=audienceGraphData(now);
        var isShared=sharedHistoryFresh(now);
        var late=data&&(isShared?now-data.lastAt>=SHARED_FRESH_MS:networkError||now-data.lastAt>=SPOT_MAX_AGE);
        set(fields.historySource,isShared?'Shared':'Local');
        setAttr(fields.historySource,'data-source',isShared?'shared':'local');
        setAttr(fields.historySource,'title',isShared?'Network-wide audience history collected once per minute; browser refresh about every six minutes.':'Local browser history fallback until shared readings are available.');
        fields.historyRanges.forEach(function(button,i){setAttr(button,'aria-pressed',String(historyWindowMs===(i===0?AUD_WINDOW_MS:DAILY_WINDOW_MS)));});
        set(fields.historyStats[0],data?fmtNum.format(data.peak):'—');
        set(fields.historyStats[1],data?fmtNum.format(data.average):'—');
        set(fields.historyStats[2],data?fmtNum.format(data.low):'—');
        set(fields.historyYMax,data?fmtNum.format(data.yMax):'—');
        set(fields.historyYMid,data?fmtNum.format(data.yMid):'—');
        set(fields.historyYMin,data?fmtNum.format(data.yMin):'—');
        setAttr(fields.historyLine,'d',data?data.path:'');
        setAttr(fields.historyDots,'d',data?data.dots:'');
        updateHistoryInspection(data);
        function rangeLabel(ms){var m=Math.round(ms/60000);return m>=120&&m%60===0?m/60+'h':m+'m';}
        fields.historyXTicks.forEach(function(tick,i){
            set(tick,data?data.axisLabels[i]:'—');
            setAttr(tick,'title',data?data.axisTitles[i]:'Waiting for readings');
            // Avoid repeating minute-resolution labels during the first few readings.
            setHidden(tick,i===1||i===3?!data||data.domainMs<240000:i===2?!data||data.domainMs<120000:false);
        });
        var note='Collecting audience readings';
        if(data){
            var readingLabel=fmtNum.format(data.samples)+(data.samples===1?' reading':' readings');
            var spanLabel=data.domainMs>=historyWindowMs?(historyWindowMs===DAILY_WINDOW_MS?'rolling 24-hour window':'rolling 60-min window'):data.spanMs<60000?'building history':rangeLabel(data.spanMs)+' collected';
            note=late?'Last reading '+new Date(data.lastAt).toLocaleTimeString([],{hour:'numeric',minute:'2-digit',hour12:true})+' • '+readingLabel:readingLabel+' • '+spanLabel;
            if(data.gaps)note+=' • gaps shown';
            if(isShared)note+=' • updated '+new Date(data.lastAt).toLocaleTimeString([],{hour:'numeric',minute:'2-digit',hour12:true});
        }
        set(fields.historyNote,note);
        setAttr(fields.historySvg,'aria-label',data?'Sampled DBN audience history: '+data.samples+' readings; peak '+data.peak+', sample average '+data.average+', low '+data.low+', latest '+data.latest+(data.gaps?'; gaps indicate missing readings':'')+(late?'; historical readings only':'')+'.':'Network audience history is collecting readings.');
        setAttr(fields.historyStats[1],'title','Arithmetic average of available directory readings; missing intervals are not estimated.');
        return data;
    }
    function set(node,value) { if(node.textContent!==value)node.textContent=value; }
    function setAttr(node,key,value){if(node.getAttribute(key)!==value)node.setAttribute(key,value);}
    function setHidden(node,hidden){if(node.hidden!==hidden)node.hidden=hidden;}
    function renderNetworkActivity(network){
        // DBN's owner-confirmed public roster is the denominator; absence from a fresh
        // public snapshot means no viewers reported, not a verified live zero.
        var available=network.available&&Number.isSafeInteger(network.members)&&network.members>0&&Number.isSafeInteger(network.active)&&network.active>=0&&network.active<=network.members;
        var state=available?(network.stale||networkError?'stale':'fresh'):'waiting';
        var active=available?network.active:null,inactive=available?network.members-active:null;
        var percent=available?active/network.members*100:null,rounded=available?Math.round(percent):null;
        var header=available?(state==='stale'?'Last known · '+fmtNum.format(rounded)+'% active':fmtNum.format(rounded)+'% of '+fmtNum.format(network.members)+' channels active'):(networkError?'Directory unavailable':'Directory pending');
        var detail=available?fmtNum.format(active)+' of '+fmtNum.format(network.members)+' DBN channels have viewers reported; '+fmtNum.format(inactive)+' have no viewers reported in the public directory snapshot. '+(state==='stale'?'Last known reading; waiting for a successful update.':'Latest directory reading; not a live guarantee.'):header+'. No activity percentage available.';
        setAttr(fields.activity,'data-state',state);set(fields.activityPercent,header);
        set(fields.activityActive,available?fmtNum.format(active)+' active '+(active===1?'channel':'channels'):'— active channels');
        set(fields.activityInactive,available?fmtNum.format(inactive)+' inactive '+(inactive===1?'channel':'channels'):'— inactive channels');
        setAttr(fields.activityFill,'style','width:'+(available?percent.toFixed(2):'0')+'%');
        setAttr(fields.activity,'title',detail);setAttr(fields.activityTrack,'aria-label',detail);
        return {active:active,inactive:inactive,total:network.members,percent:percent,roundedPercent:rounded,status:state};
    }
    function renderCurrentRank(network){
        var r=network.currentRank,direction=r.movement;
        var label='—',note='Public directory pending',tip='';
        if(r.status==='ranked'){
            label='#'+fmtNum.format(r.rank)+' of '+fmtNum.format(r.catalogSize);
            var comparison=' · vs ~'+Math.round(network.trendWindowMs/60000)+' min ago';
            var places=r.rankChange===1||r.rankChange===-1?' place':' places';
            note=direction==='up'?'▲ '+fmtNum.format(r.rankChange)+places+comparison:
                direction==='down'?'▼ '+fmtNum.format(-r.rankChange)+places+comparison:
                direction==='same'?'— No rank change'+comparison:
                direction==='new'?'Previously unranked'+comparison:'Collecting 5-minute rank history';
            tip=r.name+' ranks #'+fmtNum.format(r.rank)+' out of '+fmtNum.format(r.catalogSize)+' DBN channels with '+fmtNum.format(r.count)+' reported connected viewers. Zero-viewer rooms are unranked. Equal viewer counts are ordered by channel name, matching the Top 10.';
            if(r.previousRank!==null)tip+=' Previous rank: #'+r.previousRank+'.';
        }else if(r.status==='outside-roster'){
            label='Not ranked';note='Outside the '+fmtNum.format(r.catalogSize)+'-channel DBN roster';
            tip='This channel is not in the shared public DBN roster, so it is not assigned a network rank.';
        }else if(r.status==='unranked'){
            label='Unranked';note='No viewers reported in latest check';tip='Only channels with a positive public directory viewer count receive a rank. A missing entry is not a verified live zero.';
        }else if(network.stale||networkError){
            label='—';note='Waiting for fresh viewer counts';tip='Rank is unavailable until the next successful directory update.';
        }else{
            tip='Waiting for the public directory to provide a viewer-count snapshot.';
        }
        set(fields.currentRank,label);set(fields.currentRankNote,note);
        setAttr(fields.currentRank,'data-status',r.status);setAttr(fields.currentRankNote,'data-direction',direction);
        setAttr(fields.currentRank,'title',tip);setAttr(fields.currentRankNote,'title',tip);
    }
    // V256: reuse the shared 24-hour leaderboard and the existing directory snapshot.
    function renderCurrentPerformance(network,now){
        var r=network.currentRank,key=r.room.toLowerCase(),data=sharedLeaderboard;
        var fresh=!!(data&&data.at<=now+30000&&now-data.at<=LEADERBOARD_MAX_AGE);
        var day={status:'collecting',rank:null,eligible:null,average:null,coverage:null,readings:null,at:null};
        var dayLabel='—',dayNote='Building shared 24h history',dayTip='Rank by average reported viewers across the DBN roster; requires at least 1,080 of 1,440 minute readings.';
        if(r.status==='outside-roster'){
            day.status='outside-roster';dayLabel='Not ranked';dayNote='Outside DBN roster';
        }else if(fresh){
            var stats=data.roomStats.get(key);
            day.at=data.at;day.eligible=data.eligible;
            if(stats){
                day.readings=stats.readings;day.coverage=Math.floor(100*stats.readings/LEADERBOARD_EXPECTED);
                if(stats.rank!==null){
                    day.status='ranked';day.rank=stats.rank;day.average=stats.average;
                    dayLabel='#'+fmtNum.format(day.rank)+' of '+fmtNum.format(day.eligible);
                    dayNote=leaderboardAverage(day.average)+' avg. viewers · '+day.coverage+'% coverage';
                }else if(stats.readings>=LEADERBOARD_MINIMUM&&stats.sum===0){
                    day.status='unranked';day.average=0;dayLabel='Unranked';
                    dayNote='0.0 avg. viewers · '+day.coverage+'% coverage';
                }else{
                    day.status='insufficient';dayNote='Building history · '+day.coverage+'% coverage';
                }
                dayTip+=' '+stats.readings+' of '+LEADERBOARD_EXPECTED+' confirmed minute readings; '+data.eligible+' eligible channels; window ending '+new Date(data.at).toLocaleString()+'.';
            }else{day.status='unavailable';dayNote='24h ranking unavailable';}
        }else if(data){
            day.status='stale';dayNote='Waiting for fresh 24h history';
        }else if(leaderboardStatus==='unsupported'||leaderboardStatus==='unavailable'){
            day.status=leaderboardStatus;dayNote='Shared 24h ranking unavailable';
        }
        if(day.status==='outside-roster')dayTip='This room is not a member of the shared DBN roster.';
        set(fields.currentDayRank,dayLabel);set(fields.currentDayRankNote,dayNote);
        setAttr(fields.currentDayRank,'data-status',day.status);
        setAttr(fields.currentDayRank,'title',dayTip);setAttr(fields.currentDayRankNote,'title',dayTip);
        var share=null,shareStatus='waiting',shareText='Network audience share · waiting for fresh counts';
        var shareTip='Share of all reported DBN connections in the latest public directory reading, not unique viewers.';
        if(r.status==='outside-roster'){
            shareStatus='outside-roster';shareText='Network audience share · not applicable';
        }else if(network.available&&!network.stale&&!networkError){
            if(!Number.isSafeInteger(network.total)||network.total<=0){
                shareStatus='no-network-viewers';shareText='Network audience share · no viewers reported';
            }else if(Number.isSafeInteger(r.count)&&r.count>=0&&r.count<=network.total){
                share=r.count/network.total*100;shareStatus='ready';
                var formatted=share>0&&share<0.05?'<0.1':share.toLocaleString(undefined,{minimumFractionDigits:1,maximumFractionDigits:1});
                shareText=formatted+'% of current network audience';
                shareTip=fmtNum.format(r.count)+' of '+fmtNum.format(network.total)+' reported DBN connections. '+shareTip;
            }else{
                shareStatus='unreported';shareText='Network audience share · viewers not reported';
            }
        }
        set(fields.currentShare,shareText);setAttr(fields.currentShare,'data-status',shareStatus);setAttr(fields.currentShare,'title',shareTip);
        return {room:r.room,liveRank:r.rank,day:day,sharePercent:share,shareStatus:shareStatus};
    }
    // V234: shared historical hourly averages, never inferred from local browsing.
    var HEAT_HOUR=3600000,HEAT_DAY=86400000,HEAT_ZONE='America/Los_Angeles';
    var heatArchive=null,heatArchiveSignature=null,heatArchiveWarning=null;
    var heatOpen=false,heatCells=[],heatDates=[],heatModel=null,heatSourceRef=null,heatClockHour=null,heatFresh=null,heatWarningKey=null,heatSelection=-1,heatSelectedByUser=false;
    var heatFormatter=new Intl.DateTimeFormat('en-US',{timeZone:HEAT_ZONE,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'});
    function heatLocal(at){
        var o={};heatFormatter.formatToParts(new Date(at)).forEach(function(p){if(p.type!=='literal')o[p.type]=Number(p.value);});
        return {day:Date.UTC(o.year,o.month-1,o.day),hour:o.hour};
    }
    function heatHourLabel(hour){return (hour%12||12)+(hour<12?' AM':' PM');}
    function heatDayLabel(day){return new Date(day).toLocaleDateString('en-US',{timeZone:'UTC',weekday:'short',month:'numeric',day:'numeric'});}
    function admitHeatArchive(payload,records){
        var next=null,warning=null;
        if(payload.hourlyVersion===1&&Array.isArray(payload.hourly)){
            var maxHour=Math.floor(records[records.length-1].at/HEAT_HOUR),prev=-1;
            if(payload.hourly.length&&payload.hourly.length<=193&&payload.hourly.every(function(row){
                if(!Array.isArray(row)||row.length!==3||!Number.isSafeInteger(row[0])||row[0]<=prev||row[0]<maxHour-192||row[0]>maxHour||
                   !Number.isSafeInteger(row[1])||row[1]<1||row[1]>60||!Number.isSafeInteger(row[2])||row[2]<0)return false;
                prev=row[0];return true;
            })){
                var latest=payload.hourly[payload.hourly.length-1],n=0,sum=0;
                // Cross-check latest bucket against the existing, validated raw readings.
                records.forEach(function(r){if(Math.floor(r.at/HEAT_HOUR)===maxHour){n++;sum+=r.total;}});
                if(latest[0]===maxHour&&latest[1]===n&&latest[2]===sum)next=payload.hourly.map(function(row){return row.slice();});
            }
            if(!next)warning='Hourly archive could not be validated';
        }else if(payload.hourlyVersion!==undefined||payload.hourly!==undefined)warning='Hourly archive format unavailable';
        var signature=next?JSON.stringify(next):null;
        if(signature!==heatArchiveSignature){heatArchive=next;heatArchiveSignature=signature;}
        heatArchiveWarning=warning;
    }
    function rawHeatHours(){
        var hours=new Map();
        sharedAudience.forEach(function(r){
            var h=Math.floor(r.at/HEAT_HOUR),row=hours.get(h);
            if(!row){row=[h,0,0];hours.set(h,row);}
            row[1]++;row[2]+=r.total;
        });
        return Array.from(hours.values());
    }
    function makeHeatModel(now){
        var today=heatLocal(now),days=[],cells=[],lookup=new Map();
        for(var d=0;d<7;d++){
            var day=today.day-(6-d)*HEAT_DAY,entry={day:day,label:heatDayLabel(day),total:0,samples:0,hours:0};
            days.push(entry);lookup.set(day,d);
            for(var h=0;h<24;h++)cells.push({day:day,hour:h,samples:0,total:0,average:null,level:'missing',future:day===today.day&&h>today.hour});
        }
        var buckets=heatArchive||rawHeatHours();
        buckets.forEach(function(row){
            var p=heatLocal(row[0]*HEAT_HOUR),d=lookup.get(p.day);
            if(d===undefined)return;
            var cell=cells[d*24+p.hour];
            // During the autumn DST change, both UTC hours map to the same Pacific
            // hour. Combine actual samples, not unweighted averages.
            cell.samples+=row[1];cell.total+=row[2];cell.future=false;
        });
        var min=Infinity,max=-Infinity,peak=null,latest=-1,observed=0,sampleCount=0;
        cells.forEach(function(c,i){
            if(!c.samples)return;
            c.average=c.total/c.samples;min=Math.min(min,c.average);max=Math.max(max,c.average);
            if(!peak||c.average>peak.average||(c.average===peak.average&&i>peak.index))peak={index:i,day:c.day,hour:c.hour,average:c.average,samples:c.samples};
            latest=i;observed++;sampleCount+=c.samples;
            var day=days[Math.floor(i/24)];day.samples+=c.samples;day.total+=c.total;day.hours++;
        });
        cells.forEach(function(c){
            if(!c.samples){c.level=c.future?'future':'missing';return;}
            c.level=String(max===min?2:Math.min(4,Math.floor((c.average-min)/(max-min)*5)));
        });
        // A day with only a few readings must not be declared the busiest day.
        // Require 720 real minute readings (12 hours) and compare weighted averages.
        var busiest=null;
        days.forEach(function(d){
            if(d.samples<720)return;
            var avg=d.total/d.samples;
            if(!busiest||avg>=busiest.average)busiest={day:d.day,average:avg,samples:d.samples};
        });
        return {days:days,cells:cells,observed:observed,samples:sampleCount,peak:peak,busiest:busiest,latest:latest,
            min:observed?min:null,max:observed?max:null,source:heatArchive?'shared-hourly':sharedAudience.length?'shared-raw':'pending'};
    }
    function heatCellText(c){
        var label=heatDayLabel(c.day)+' · '+heatHourLabel(c.hour)+' Pacific';
        if(!c.samples)return label+' · '+(c.future?'Not yet reached':'No readings');
        return label+' · '+fmtNum.format(Math.round(c.average))+' avg viewers · '+fmtNum.format(c.samples)+(c.samples===1?' reading':' readings');
    }
    function chooseHeatCell(index,focus){
        if(!heatModel||!heatCells[index])return;
        if(heatSelection>=0&&heatSelection!==index&&heatCells[heatSelection])setAttr(heatCells[heatSelection],'tabindex','-1');
        heatSelection=index;
        setAttr(heatCells[index],'tabindex','0');
        set(fields.heatDetail,heatCellText(heatModel.cells[index]));
        if(focus&&typeof heatCells[index].focus==='function')try{heatCells[index].focus();}catch(_){}
    }
    function mountHeatGrid(){
        if(heatCells.length)return;
        for(var d=0;d<7;d++){
            var row=el('div','dbn234-heat-row','',fields.heatGrid);row.setAttribute('role','row');
            var day=el('span','dbn234-heat-day','',row);day.setAttribute('role','rowheader');heatDates.push(day);
            for(var h=0;h<24;h++){
                (function(i){
                    var cell=el('button','dbn234-heat-cell','',row);cell.setAttribute('type','button');cell.setAttribute('role','gridcell');cell.setAttribute('tabindex','-1');
                    cell.onmouseenter=function(){heatSelectedByUser=true;chooseHeatCell(i,false);};
                    cell.onfocus=function(){heatSelectedByUser=true;chooseHeatCell(i,false);};
                    cell.onclick=function(){heatSelectedByUser=true;chooseHeatCell(i,false);};
                    cell.onkeydown=function(e){
                        var next=i;
                        if(e.key==='ArrowLeft')next=i-1;
                        else if(e.key==='ArrowRight')next=i+1;
                        else if(e.key==='ArrowUp')next=i-24;
                        else if(e.key==='ArrowDown')next=i+24;
                        else if(e.key==='Home')next=i-i%24;
                        else if(e.key==='End')next=i-i%24+23;
                        else return;
                        if(e.preventDefault)e.preventDefault();
                        heatSelectedByUser=true;chooseHeatCell(Math.max(0,Math.min(167,next)),true);
                    };
                    heatCells.push(cell);
                })(d*24+h);
            }
        }
    }
    function mountActivityHeatmap(parent){
        var section=fields.heatSection=el('section','dbn234-heatmap','',parent);section.setAttribute('aria-label','DBN activity heatmap');
        var button=fields.heatToggle=el('button','dbn234-heat-toggle','',section);button.setAttribute('type','button');
        button.setAttribute('aria-expanded','false');button.setAttribute('aria-controls',ID+'-heatmap-body');
        el('span','dbn227-label dbn234-heat-label','Network activity heatmap',button);
        var right=el('span','dbn234-heat-right','',button);
        fields.heatHeaderState=el('span','dbn234-heat-header-state','7 days · Pacific time',right);
        fields.heatChevron=el('span','dbn234-heat-chevron','▾',right);fields.heatChevron.setAttribute('aria-hidden','true');
        var body=fields.heatBody=el('div','dbn234-heat-body','',section);body.id=ID+'-heatmap-body';body.hidden=true;
        var top=el('div','dbn234-heat-top','',body);
        fields.heatCoverage=el('span','dbn234-heat-coverage','Waiting for shared history',top);
        var legend=el('div','dbn234-heat-legend','',top);legend.setAttribute('aria-label','Relative activity scale: quietest to busiest recorded hours; blank is no reading');
        el('span','','Quietest',legend);
        for(var i=0;i<5;i++)el('span','dbn234-heat-swatch','',legend).setAttribute('data-level',String(i));
        el('span','','Busiest',legend);
        el('span','dbn234-heat-swatch dbn234-heat-nodata','',legend).setAttribute('data-level','missing');
        el('span','','No data',legend);
        var summary=el('div','dbn234-heat-summary','',body);
        fields.heatPeak=el('span','','Highest sampled hour: —',summary);
        fields.heatBusiest=el('span','','Busiest day: —',summary);
        var scroll=el('div','dbn234-heat-scroll','',body);
        var chart=fields.heatGrid=el('div','dbn234-heat-grid','',scroll);chart.setAttribute('role','grid');chart.setAttribute('aria-label','Average connected viewers by Pacific date and hour. Use arrow keys to move between hours.');
        var heading=el('div','dbn234-heat-row dbn234-heat-axis','',chart);heading.setAttribute('role','row');
        el('span','','',heading).setAttribute('role','columnheader');
        for(var h=0;h<24;h+=3){
            var time=el('span','dbn234-heat-hour',heatHourLabel(h),heading);time.setAttribute('role','columnheader');time.setAttribute('aria-colspan','3');
        }
        fields.heatDetail=el('div','dbn234-heat-detail','Select an hour for its recorded audience average.',body);
        fields.heatDetail.setAttribute('aria-live','polite');
        button.onclick=function(){setDashboardExpanded('heatmap',!heatOpen);};
    }
    function renderActivityHeatmap(now){
        setAttr(fields.heatToggle,'aria-expanded',String(heatOpen));set(fields.heatChevron,heatOpen?'▴':'▾');setHidden(fields.heatBody,!heatOpen);
        if(heatOpen)mountHeatGrid();
        var source=heatArchive?'shared-hourly':sharedAudience.length?'shared-raw':'pending';
        var diag={expanded:heatOpen,source:source,timezone:HEAT_ZONE,archiveHours:heatArchive?heatArchive.length:0,lastAt:sharedLastAt,error:heatArchiveWarning};
        // When collapsed, do not create the 168 cells, format dates, or update the layout.
        if(!heatOpen)return diag;
        var fresh=sharedHistoryFresh(now),ref=heatArchive||sharedAudience,clockHour=Math.floor(now/HEAT_HOUR);
        if(!heatModel||heatSourceRef!==ref||heatClockHour!==clockHour||heatFresh!==fresh||heatWarningKey!==heatArchiveWarning){
            heatModel=makeHeatModel(now);heatSourceRef=ref;heatClockHour=clockHour;heatFresh=fresh;heatWarningKey=heatArchiveWarning;
            var m=heatModel;
            m.days.forEach(function(d,i){set(heatDates[i],d.label);});
            m.cells.forEach(function(c,i){
                var node=heatCells[i],desc=heatCellText(c);
                setAttr(node,'data-level',c.level);setAttr(node,'aria-label',desc);setAttr(node,'title',desc);
            });
            var readings=fmtNum.format(m.samples)+(m.samples===1?' reading':' readings');
            var coverage=m.observed+' of 168 hour slots · '+readings;
            if(source==='pending')coverage='Waiting for shared history';
            else if(source==='shared-raw')coverage+=heatArchiveWarning?' · Hourly archive unavailable':' · Worker upgrade needed for 7 days';
            if(source!=='pending'&&!fresh)coverage+=' · Last known history';
            set(fields.heatCoverage,coverage);
            set(fields.heatPeak,m.peak?'Highest sampled hour: '+heatDayLabel(m.peak.day)+' '+heatHourLabel(m.peak.hour)+' · '+fmtNum.format(Math.round(m.peak.average))+' avg':'Highest sampled hour: —');
            set(fields.heatBusiest,m.busiest?'Busiest day: '+heatDayLabel(m.busiest.day)+' · '+fmtNum.format(Math.round(m.busiest.average))+' avg':'Busiest day: collecting 12 hours of readings');
            var target=heatSelection;
            if(!heatSelectedByUser||target<0)target=m.latest>=0?m.latest:144+heatLocal(now).hour;
            chooseHeatCell(target,false);
        }
        diag.observedHours=heatModel.observed;diag.samples=heatModel.samples;diag.peak=heatModel.peak;diag.busiest=heatModel.busiest;diag.fresh=fresh;
        return diag;
    }

    function render() {
        attach();if(!mount())return;
        applyDashboardLayout();
        var s=snapshot(),now=Date.now();
        if(lastUid!==s.uid){lastUid=s.uid;anchor=null;activeSince=now;cycleDirty=true;}
        var c=broadcastClock(s,now),disconnected=!!sock&&sock.connected===false,stats=readStats(s.queue,now);
        rememberSurfDuration(s,now);
        var cycle=cycleStatus(s,c,stats,now),network=networkStatus(now),channelSurf=renderChannelSurf(network,now);
        renderBannerViewerBadges(network,now);
        var status=disconnected?'RECONNECTING':c&&c.paused?'DBN • PAUSED':s.current&&!s.transition?'LIVE ON DBN':'DBN • WAITING';
        setAttr(bar,'data-status',disconnected||!s.current||s.transition?'waiting':c&&c.paused?'paused':'live');
        set(fields.live,status);
        renderCurrentRank(network);
        var currentChannelPerformance=renderCurrentPerformance(network,now);
        var individualChannelRecord=renderIndividualRecord(network,now);
        var channelOfDay=renderDailyFeature(network,now);
        var channelHistory=renderChannelHistory(network,now);
        var hourHistory=renderAudienceHistory(now),dayPeak=renderDailyPeak(now),audienceExport=renderAudienceExport(now);
        set(fields.audience,network.available?fmtNum.format(network.total)+' connected':'—');
        var networkActivity=renderNetworkActivity(network);
        var hasTrend=network.trendAt!==null,minutes=hasTrend?Math.round(network.trendWindowMs/60000):null;
        var trendLabel=hasTrend?'~'+minutes+' min ago':'History pending';
        var hasAudienceTrend=Number.isFinite(network.audienceBaselineAt),audienceMinutes=hasAudienceTrend?Math.round(network.audienceTrendWindowMs/60000):null;
        var audienceTrendLabel=hasAudienceTrend?'~'+audienceMinutes+' min ago':'History pending';
        var momentumDir=!hasAudienceTrend?'pending':network.momentum>0?'up':network.momentum<0?'down':'same';
        var momentumText=hasAudienceTrend?(momentumDir==='up'?'▲ +'+fmtNum.format(network.momentum)+' viewers':momentumDir==='down'?'▼ −'+fmtNum.format(-network.momentum)+' viewers':'— No change')+' · vs '+audienceTrendLabel+(network.audienceTrendSource==='shared'?' · Shared':''):network.stale||networkError?'Audience trend unavailable':'Collecting 5-minute audience history';
        set(fields.momentum,momentumText);
        setAttr(fields.momentum,'data-direction',momentumDir);
        setAttr(fields.momentum,'title',hasAudienceTrend?'Current public directory total compared with the '+(network.audienceTrendSource==='shared'?'network-wide Cloudflare':'local public directory')+' reading from '+new Date(network.audienceBaselineAt).toLocaleTimeString([],{hour:'numeric',minute:'2-digit',hour12:true}):'Comparison requires a valid directory snapshot from approximately five minutes earlier.');
        var yesterday=renderYesterdayAudience(network,now);
        var rising=network.rising;
        set(fields.risingWindow,hasTrend?'~'+minutes+' min':'5 min');
        setHidden(fields.risingLink,!rising);
        setHidden(fields.risingEmpty,!!rising);
        if(rising){
            var gainLabel='▲ +'+fmtNum.format(rising.gain)+(rising.gain===1?' viewer':' viewers');
            setAttr(fields.risingLink,'href','/r/'+encodeURIComponent(rising.room));
            setAttr(fields.risingLink,'title','Visit '+rising.name+' — '+fmtNum.format(rising.previousCount)+' → '+fmtNum.format(rising.count)+' reported viewers vs '+trendLabel);
            set(fields.risingName,rising.name);set(fields.risingCount,gainLabel);
        }else{
            set(fields.risingEmpty,network.stale||networkError?'Waiting for fresh viewer counts':hasTrend?'No viewer gains in this interval':'Collecting 5-minute history');
        }
        fields.leaderboardButtons.forEach(function(button,i){setAttr(button,'aria-pressed',String(leaderboardMode===['live','24h','7d'][i]));});
        var leaderboard;
        if(leaderboardMode==='24h')leaderboard=render24hLeaderboard(now);
        else if(leaderboardMode==='7d')leaderboard=renderWeeklyLeaderboard(now);
        else{
            set(fields.rankWindow,hasTrend?'~'+minutes+'m rank change':network.stale||networkError?'Trend unavailable':'History pending');
            setAttr(fields.rankWindow,'title',hasTrend?'Rank changes use the earlier room-level public directory snapshot. NEW means a channel entered the Top 10.':'Rank movements need about five minutes of directory history.');
            for(var i=0;i<fields.trends.length;i++){
                var field=fields.trends[i],trend=network.top[i];
                setHidden(field.link,!trend);
                if(!trend)continue;
                setAttr(field.link,'href','/r/'+encodeURIComponent(trend.room));
                setAttr(field.link,'title',trend.name+' — '+fmtNum.format(trend.count)+' connected');
                set(field.name,trend.name);set(field.count,fmtNum.format(trend.count));
                var move=trend.movement,change=trend.rankChange;
                setAttr(field.movement,'data-direction',move);
                set(field.movement,move==='up'?'▲'+fmtNum.format(change):move==='down'?'▼'+fmtNum.format(-change):move==='new'?'NEW':move==='same'?'—':'…');
                setAttr(field.movement,'title',move==='pending'?'Waiting for an earlier directory snapshot':move==='new'?(trend.previousRank===null?'Entered Top 10; not active in the earlier snapshot':'Entered Top 10 from rank '+trend.previousRank):move==='same'?'Rank unchanged':(move==='up'?'Up ':'Down ')+fmtNum.format(Math.abs(change))+' rank'+(Math.abs(change)===1?'':'s')+' from #'+trend.previousRank);
            }
            setHidden(fields.trendColumns[0],network.top.length===0);
            setHidden(fields.trendColumns[1],network.top.length<=5);
            setHidden(fields.empty,network.top.length>0);
            set(fields.empty,network.available?'No listed DBN viewers':networkError?'Public directory unavailable':'Public directory pending');
            leaderboard={mode:'live',shown:network.top.length,shared24hAt:sharedLeaderboard?sharedLeaderboard.at:null,shared24hStatus:leaderboardStatus};
        }
        var dataHealth=renderDataHealth(network,now);
        for(var j=0;j<fields.spotlights.length;j++){
            var item=fields.spotlights[j],link=item.link,spot=network.spotlights[j];
            setHidden(link,!spot);
            if(!spot)continue;
            setAttr(link,'href','/r/'+encodeURIComponent(spot.room));
            setAttr(link,'title','Visit '+spot.name+' — no viewers reported in the last two directory checks');
            set(item.name,spot.name);
        }
        setHidden(fields.spotEmpty,network.spotlights.length>0);
        set(fields.spotEmpty,network.available?(network.stale||networkError?'Waiting for fresh viewer counts':!network.spotlightReady?'Confirming inactive channels…':'No confirmed inactive DBN channels'):networkError?'Public directory unavailable':'Public directory pending');
        set(fields.spotNote,network.spotlights.length?'No viewers reported in last 2 checks • checks every minute':network.stale||networkError?'Spotlight resumes when counts refresh.':network.available&&!network.spotlightReady?'Confirming with a second check in about 15 seconds.':'');

        for(var k=0;k<fields.gems.length;k++){
            var gemItem=fields.gems[k],gem=network.gems[k];
            setHidden(gemItem.link,!gem);
            if(!gem)continue;
            var countLabel=fmtNum.format(gem.count)+(gem.count===1?' viewer':' viewers');
            setAttr(gemItem.link,'href','/r/'+encodeURIComponent(gem.room));
            setAttr(gemItem.link,'title','Visit '+gem.name+' — '+countLabel+' reported in latest directory reading');
            set(gemItem.name,gem.name);set(gemItem.count,countLabel);
        }
        setHidden(fields.gemEmpty,network.gems.length>0);
        set(fields.gemEmpty,network.gemsReady?'No qualifying DBN channels with 1–3 viewers':'Waiting for fresh viewer counts');

        var networkActivityHeatmap=renderActivityHeatmap(now);
        lastState={version:275,channelSurf:channelSurf,audienceExport:audienceExport,dataHealth:dataHealth,individualChannelRecord:individualChannelRecord,dashboardPreferences:dashboardPreferenceSummary(),recordBook:renderRecordBook(now),programLeaderboard:renderProgramBoard(now),currentChannelPerformance:currentChannelPerformance,networkAudienceYesterday:yesterday,leaderboard:leaderboard,channelOfDay:channelOfDay,channelAudienceHistory:channelHistory,networkActivityHeatmap:networkActivityHeatmap,channel:string(window.CHANNEL&&window.CHANNEL.name),status:status,cycle:cycle.value,cycleNote:cycle.note,cycleSeconds:cycle.seconds,cycleUnknown:cycle.unknown,cycleSource:cycle.source,currentChannelRanking:network.currentRank,networkAudience:network.total,bannerAudienceBadges:Object.assign({},bannerStats),networkActivity:networkActivity,networkAudiencePeak24h:dayPeak,networkAudiencePeak24hStorageRecords:(sharedHistoryFresh(now)?sharedAudience:dailyAudienceHistory).length,sharedAudienceHistory:{source:sharedHistoryFresh(now)?'shared':'local',endpoint:SHARED_URL,records:sharedAudience.length,lastAt:sharedLastAt,fetchedAt:sharedFetchedAt,refreshIntervalMs:SHARED_POLL_MS,error:sharedError},networkAudienceHistory:hourHistory?{source:hourHistory.source,sampleCount:hourHistory.samples,firstAt:hourHistory.firstAt,lastAt:hourHistory.lastAt,spanMs:hourHistory.spanMs,windowMs:hourHistory.domainMs,axisTimes:hourHistory.axisTimes.slice(),peakMarkerAt:hourHistory.peakPoint?hourHistory.peakPoint.at:null,peak:hourHistory.peak,average:hourHistory.average,low:hourHistory.low,latest:hourHistory.latest,gaps:hourHistory.gaps}:null,networkAudienceHistoryStorageRecords:(sharedHistoryFresh(now)?sharedAudience:historyWindowMs===DAILY_WINDOW_MS?dailyAudienceHistory:audienceHistory).length,networkAudienceHistoryWindowMs:historyWindowMs,networkAudienceMomentum:network.momentum,networkAudienceTrendSource:network.audienceTrendSource||null,networkAudienceTrendBaselineAt:network.audienceBaselineAt??null,networkAudienceTrendWindowMs:network.audienceTrendWindowMs??null,fastestRisingChannel:network.rising,fastestRisingDefinition:'Greatest positive absolute viewer gain among all DBN channels, compared with the recent room-level directory baseline; ties prefer higher current count, then channel name',networkTrendBaselineAt:network.trendAt,networkTrendWindowMs:network.trendWindowMs,networkTrendHistoryRecords:trendHistory.length,networkListedRooms:network.listed,networkActiveRooms:network.active,networkCatalogRooms:network.members,networkSource:'CyTube public directory',networkRosterSource:'97 DBN channels, owner-confirmed public listing enabled',networkUpdatedAt:network.at,networkStale:network.stale,networkError:networkError,trending:network.top,inactiveSpotlight:network.spotlights,hiddenGems:network.gems,hiddenGemsReady:network.gemsReady,hiddenGemsDefinition:'DBN public rooms with 1–3 reported viewers, excluding the current room and Top 10',hiddenGemsRotationMs:ROTATE_MS,spotlightDefinition:'Owner-confirmed public DBN rooms with no viewers reported in two recent directory snapshots; current room excluded; not a live guarantee',spotlightPreviousAt:network.previousAt,spotlightReady:network.spotlightReady,spotlightConfirmationIntervalMs:CONFIRM_MS,networkRegularIntervalMs:FRESH_MS,dashboardPlacement:'Stable MOTD bottom mount, 24px inset (12px mobile)',barPresent:bar.isConnected,readOnly:true};
    }
    function tick() { try { render(); } catch (e) { lastState.error=String(e && e.message || e); } }
    window.DBNLiveBroadcastCheck = function(){tick(); var result=Object.assign({},lastState); console.table(result); return result;};
    function start() {
        loadDashboardPrefs();loadSurfMode();loadSurfSkip();
        if(typeof window.addEventListener==='function')window.addEventListener('storage',function(e){
            if(e.key===DASH_PREF_KEY||e.key===null){loadDashboardPrefs();tick();}
            if(e.key===SURF_KEY||e.key===null){loadSurfMode();tick();}
            if(e.key===SURF_FAVORITES_KEY&&surfMode==='favorites')tick();
            if(e.key===SURF_RECENT_KEY||e.key===null)tick();
            if(e.key===SURF_SKIP_KEY||e.key===null){loadSurfSkip();tick();}
            if(e.key===SURF_DURATION_KEY&&surfSkipCommercials)tick();
        });
        rememberAudience(Date.now());adoptCache(Date.now());adoptSharedAudience(Date.now());tick();window.setInterval(tick,1000);
        window.setTimeout(refreshNetwork,1500+Math.floor(Math.random()*2500));
        window.setInterval(refreshNetwork,5000);
        window.setTimeout(refreshSharedHistory,750+Math.floor(Math.random()*1500));
        window.setInterval(refreshSharedHistory,10000);
        document.addEventListener('visibilitychange',function(){if(!document.hidden){loadDashboardPrefs();loadSurfMode();loadSurfSkip();refreshNetwork();refreshSharedHistory();tick();}});
        console.info('[DBN V275] Recently Aired program audience performance, optional channel audience comparison, channel audience activity breakdown, interactive channel history, same-time-yesterday channel comparison, current channel performance, same-time-yesterday audience comparison, duration-aware Recently Aired, shared 24h channel leaderboard, Commercial-free Recently aired, Channel of the Day, enhanced shared channel audience history, full Now Playing search titles, Surprise Me, recent channels, favorites, live search, heatmap and carousel viewer badges. Use DBNLiveBroadcastCheck() and DBNLiveSearchCheck() for diagnostics.');
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',start,{once:true}); else start();
})();
} catch (error) { console.error('[DBN V275] Broadcast dashboard startup failed:',error); }

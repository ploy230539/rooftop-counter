// ===== Competitor Map — ร้านสะดวกซักคู่แข่งรอบจุดที่สนใจ (Google Places) =====
// Copyright (c) 2025-2026 Kanyarat Saosomphop. All rights reserved.
//
// ใช้หมุดแดง (จุดที่ค้นหา) เป็นศูนย์กลาง ถ้าไม่มีหมุดใช้กลางจอ แล้วค้นร้านซักผ้า
// ในรัศมี 1 กม. จาก Google Places → แสดงบนแผนที่พร้อมระยะทาง + รายการเรียงใกล้→ไกล
(function () {
    const RADIUS_M = 1000;   // รัศมีค้นหาคู่แข่ง (คงที่ 1 กม.)

    // คำค้นเพิ่มเติม (นอกจาก type=laundry) — แต่ละคำ = 1 request ของ Places API
    const TEXT_QUERIES = ['ร้านสะดวกซัก', 'ซักผ้าหยอดเหรียญ', 'laundromat'];

    // แบรนด์ที่รู้จัก — เพิ่ม/แก้ได้ (match จากชื่อร้าน)
    const BRANDS = [
        { key: '24wash',     label: '24WASH (ของเรา)', re: /24\s*-?\s*wash/i,             color: '#f97316', self: true, ours: true },
        { key: 'otteri',     label: 'Otteri',          re: /otteri|ออตเตอรี่|อ๊อตเตอรี่/i, color: '#0ea5e9', self: true },
        { key: 'washxpress', label: 'WashXpress',      re: /wash\s*x\s*press|วอชเอ็กซ์/i,  color: '#2563eb', self: true },
        { key: 'codeclean',  label: 'Code Clean',      re: /code\s*clean/i,                color: '#8b5cf6', self: true },
        { key: 'washoff',    label: 'Wash Off',        re: /wash\s*off/i,                  color: '#14b8a6', self: true },
        { key: 'easywash',   label: 'Easy Wash & Dry', re: /easy\s*wash/i,                 color: '#22c55e', self: true },
        { key: 'mquan',      label: 'Mquan',           re: /mquan/i,                       color: '#eab308', self: true },
        { key: 'laundrybar', label: 'Laundry Bar',     re: /laundry\s*bar/i,               color: '#ec4899', self: true }
    ];
    const SELF_RE = /สะดวกซัก|หยอดเหรียญ|ซักอบ|coin|laundromat|self.?service|wash\s*(&|and|n)?\s*dry|24\s*(ชม|hr|h\b)/i;
    const SERVICE_RE = /ซักรีด|ซักแห้ง|รีดผ้า|dry\s*clean|ironing/i;
    const OTHER_SELF_COLOR = '#ef4444';   // ร้านสะดวกซักอื่นๆ
    const SERVICE_COLOR = '#64748b';      // ร้านซักรีด/ซักแห้ง (บริการ ไม่ใช่หยอดเหรียญ)

    let map = null;
    let layer = null;           // L.LayerGroup ของคู่แข่งทั้งหมด
    let center = null;          // L.LatLng ที่ใช้ค้นล่าสุด
    let items = [];             // { id, name, address, latlng, dist, rating, reviews, url, brand, cat, manual }
    let showLabels = true;
    let showService = true;
    let addMode = false;
    let busy = false;

    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const fmtDist = m => m >= 1000 ? (m / 1000).toFixed(2) + ' กม.' : Math.round(m) + ' ม.';

    function hook() { return window.RC_MAP || null; }
    function status(msg) { const h = hook(); if (h) h.showStatus(msg); }

    // ---------- classification ----------
    function classify(name, types) {
        const brand = BRANDS.find(b => b.re.test(name || '')) || null;
        let cat;
        if (brand) cat = 'self';
        else if (SERVICE_RE.test(name || '')) cat = 'service';
        else if (SELF_RE.test(name || '')) cat = 'self';
        else cat = 'self';   // type=laundry ที่ไม่ระบุ → นับเป็นร้านซักผ้า (ตรวจด้วยตาอีกที)
        return { brand, cat };
    }
    function colorOf(it) {
        if (it.brand) return it.brand.color;
        return it.cat === 'service' ? SERVICE_COLOR : OTHER_SELF_COLOR;
    }
    function brandLabel(it) {
        if (it.brand) return it.brand.label;
        return it.cat === 'service' ? 'ซักรีด/ซักแห้ง' : 'สะดวกซักอื่นๆ';
    }

    // ---------- Google Places ----------
    const FIELDS = ['id', 'displayName', 'location', 'formattedAddress', 'rating',
        'userRatingCount', 'businessStatus', 'types', 'googleMapsURI'];

    function fromNewPlace(p) {
        if (!p || !p.location) return null;
        if (p.businessStatus === 'CLOSED_PERMANENTLY') return null;
        return {
            id: p.id, name: p.displayName || '(ไม่มีชื่อ)', address: p.formattedAddress || '',
            latlng: L.latLng(p.location.lat(), p.location.lng()),
            rating: p.rating || null, reviews: p.userRatingCount || 0,
            url: p.googleMapsURI || ('https://www.google.com/maps/place/?q=place_id:' + p.id),
            types: p.types || []
        };
    }
    function fromLegacy(r) {
        if (!r || !r.geometry) return null;
        if (r.business_status === 'CLOSED_PERMANENTLY') return null;
        return {
            id: r.place_id, name: r.name || '(ไม่มีชื่อ)', address: r.formatted_address || r.vicinity || '',
            latlng: L.latLng(r.geometry.location.lat(), r.geometry.location.lng()),
            rating: r.rating || null, reviews: r.user_ratings_total || 0,
            url: 'https://www.google.com/maps/place/?q=place_id:' + r.place_id,
            types: r.types || []
        };
    }

    // ป้องกันปุ่มค้าง ถ้า Google ไม่ตอบ
    function withTimeout(promiseFn, ms) {
        return new Promise((resolve, reject) => {
            const t = setTimeout(() => reject(new Error('TIMEOUT')), ms);
            Promise.resolve().then(promiseFn).then(
                v => { clearTimeout(t); resolve(v); },
                e => { clearTimeout(t); reject(e); });
        });
    }

    async function searchNewApi(lib, c) {
        const ctr = { lat: c.lat, lng: c.lng };
        const jobs = [];
        jobs.push(withTimeout(() => lib.Place.searchNearby({
            fields: FIELDS,
            locationRestriction: { center: ctr, radius: RADIUS_M },
            includedTypes: ['laundry'],
            maxResultCount: 20,
            rankPreference: lib.SearchNearbyRankPreference ? lib.SearchNearbyRankPreference.DISTANCE : 'DISTANCE',
            language: 'th', region: 'th'
        }), 15000));
        TEXT_QUERIES.forEach(q => jobs.push(withTimeout(() => lib.Place.searchByText({
            textQuery: q, fields: FIELDS,
            locationBias: { center: ctr, radius: RADIUS_M },
            maxResultCount: 20, language: 'th', region: 'th'
        }), 15000)));
        const res = await Promise.allSettled(jobs);
        const ok = res.filter(r => r.status === 'fulfilled');
        if (ok.length === 0) throw res[0].reason || new Error('Places API (New) failed');
        const out = [];
        ok.forEach(r => (r.value.places || []).forEach(p => { const x = fromNewPlace(p); if (x) out.push(x); }));
        return out;
    }

    function legacyCall(svc, fn, req) {
        return new Promise((resolve, reject) => {
            svc[fn](req, (results, st) => {
                const S = google.maps.places.PlacesServiceStatus;
                if (st === S.OK) resolve(results || []);
                else if (st === S.ZERO_RESULTS) resolve([]);
                else reject(new Error(st));
            });
        });
    }

    async function searchLegacyApi(lib, c) {
        const svc = new lib.PlacesService(document.createElement('div'));
        const loc = new google.maps.LatLng(c.lat, c.lng);
        const jobs = [withTimeout(() => legacyCall(svc, 'nearbySearch', { location: loc, radius: RADIUS_M, type: 'laundry', language: 'th' }), 15000)];
        TEXT_QUERIES.forEach(q => jobs.push(withTimeout(() => legacyCall(svc, 'textSearch', { query: q, location: loc, radius: RADIUS_M, language: 'th' }), 15000)));
        const res = await Promise.allSettled(jobs);
        const ok = res.filter(r => r.status === 'fulfilled');
        if (ok.length === 0) throw res[0].reason || new Error('Places API failed');
        const out = [];
        ok.forEach(r => r.value.forEach(p => { const x = fromLegacy(p); if (x) out.push(x); }));
        return out;
    }

    async function fetchPlaces(c) {
        if (!window.google || !google.maps || !google.maps.importLibrary) {
            throw new Error('NO_GOOGLE');
        }
        const lib = await google.maps.importLibrary('places');
        try {
            return await searchNewApi(lib, c);
        } catch (eNew) {
            console.warn('Places API (New) failed, trying legacy', eNew);
            try {
                return await searchLegacyApi(lib, c);
            } catch (eOld) {
                console.error('Legacy Places failed', eOld);
                const e = new Error('PLACES_DENIED');
                e.detail = (eNew && eNew.message) + ' / ' + (eOld && eOld.message);
                throw e;
            }
        }
    }

    // ---------- main search ----------
    async function runSearch() {
        const h = hook();
        if (!h || busy) return;
        map = h.getMap();
        if (!map) return;
        const pin = h.getSearchPin();
        center = pin ? pin.getLatLng() : map.getCenter();

        busy = true;
        const btn = $('btn-comp-search');
        btn.disabled = true;
        btn.textContent = '⏳ กำลังค้นหาคู่แข่ง...';
        $('comp-summary').innerHTML = '<span style="color:#94a3b8">กำลังค้นหาจาก Google Places...</span>';

        try {
            const raw = await fetchPlaces(center);
            // de-dup by place id, keep only within radius
            const seen = new Map();
            raw.forEach(p => {
                if (seen.has(p.id)) return;
                const dist = center.distanceTo(p.latlng);
                if (dist > RADIUS_M) return;
                const { brand, cat } = classify(p.name, p.types);
                seen.set(p.id, Object.assign(p, { dist, brand, cat, manual: false }));
            });
            // keep manual pins the user added earlier
            const manual = items.filter(i => i.manual).map(i => Object.assign(i, { dist: center.distanceTo(i.latlng) }));
            items = [...seen.values(), ...manual];
            render(true);
            const n = visibleItems().length;
            status(n ? `🧺 พบร้านซักผ้า ${n} ร้านในรัศมี 1 กม.` : '🧺 ไม่พบร้านซักผ้าในรัศมี 1 กม. (จาก Google)');
        } catch (e) {
            let msg;
            if (e.message === 'NO_GOOGLE') msg = '⚠️ Google Maps ยังโหลดไม่เสร็จ (หรือไม่มี API key ใน maps-config.js) — รอสักครู่แล้วลองใหม่';
            else if (e.message === 'PLACES_DENIED') {
                msg = /referer|referrer/i.test(e.detail || '')
                    ? '⚠️ key นี้ไม่อนุญาตเว็บนี้ (referrer) — เพิ่มโดเมนนี้ใน Google Cloud Console → Credentials'
                    : '⚠️ เรียก Google Places ไม่ได้ — ต้องเปิด "Places API (New)" ใน Google Cloud Console ให้ key นี้ (และเช็ค billing)';
            }
            else msg = '⚠️ ค้นหาไม่สำเร็จ: ' + e.message;
            $('comp-summary').innerHTML = `<span style="color:#f87171">${esc(msg)}</span>`;
            status(msg);
        } finally {
            busy = false;
            btn.disabled = false;
            btn.textContent = '🔍 ค้นหาคู่แข่งรัศมี 1 กม.';
        }
    }

    function visibleItems() {
        return items
            .filter(i => showService || i.cat !== 'service')
            .sort((a, b) => a.dist - b.dist);
    }

    // ---------- rendering ----------
    function ensureLayer() {
        if (!layer) layer = L.layerGroup().addTo(map);
        return layer;
    }

    function render(fit) {
        if (!map || !center) return;
        ensureLayer().clearLayers();

        // 1 km boundary + center star
        const circle = L.circle(center, {
            radius: RADIUS_M, color: '#dc2626', weight: 2.5,
            fillColor: '#dc2626', fillOpacity: 0.04, interactive: false
        }).addTo(layer);
        L.marker(center, {
            icon: L.divIcon({ className: 'comp-center', html: '★', iconSize: [34, 34], iconAnchor: [17, 17] }),
            zIndexOffset: 1000, interactive: false
        }).addTo(layer);
        // radius label on the circle edge (north)
        const north = L.latLng(center.lat + RADIUS_M / 111320, center.lng);
        L.marker(north, {
            icon: L.divIcon({ className: 'comp-radius-label', html: '1 กม.', iconSize: [50, 20], iconAnchor: [25, 10] }),
            interactive: false
        }).addTo(layer);

        const vis = visibleItems();
        vis.forEach((it, idx) => {
            const color = colorOf(it);
            const m = L.marker(it.latlng, {
                icon: L.divIcon({
                    className: 'comp-marker',
                    html: `<span style="background:${color}">${idx + 1}</span>`,
                    iconSize: [26, 26], iconAnchor: [13, 13]
                }),
                zIndexOffset: 500
            }).addTo(layer);
            if (showLabels) {
                m.bindTooltip(`${esc(shortName(it))} · ${fmtDist(it.dist)}`, {
                    permanent: true, direction: 'right', offset: [12, 0], className: 'comp-tip'
                });
            }
            m.bindPopup(popupHtml(it, idx));
            it._marker = m;
        });

        renderList(vis);
        renderSummary(vis);
        if (fit && map.getSize().x > 0) {
            map.stop();   // ยกเลิก flyTo ที่ค้างจากการค้นหาสถานที่ ไม่งั้นจะทับการซูม
            map.fitBounds(center.toBounds(RADIUS_M * 2), { padding: [20, 20], animate: false });
        }
    }

    function shortName(it) {
        const n = it.name || '';
        return n.length > 28 ? n.slice(0, 27) + '…' : n;
    }

    function popupHtml(it, idx) {
        const stars = it.rating ? `⭐ ${it.rating} (${it.reviews} รีวิว)<br>` : '';
        const link = it.url ? `<a href="${esc(it.url)}" target="_blank" rel="noopener">เปิดใน Google Maps ↗</a>` : '<i>เพิ่มเอง</i>';
        return `<b>${idx + 1}. ${esc(it.name)}</b><br>
            <span style="color:${colorOf(it)};font-weight:600">${esc(brandLabel(it))}</span><br>
            📏 ห่างจากจุดที่สนใจ <b>${fmtDist(it.dist)}</b><br>
            ${stars}${it.address ? esc(it.address) + '<br>' : ''}${link}`;
    }

    function renderSummary(vis) {
        const el = $('comp-summary');
        if (!vis.length) {
            el.innerHTML = '<span style="color:#94a3b8">ไม่พบร้านซักผ้าในรัศมี 1 กม. — ถ้าเห็นร้านใน Google Maps ให้กด "เพิ่มคู่แข่งเอง"</span>';
            return;
        }
        const self = vis.filter(i => i.cat === 'self' && !(i.brand && i.brand.ours));
        const svc = vis.filter(i => i.cat === 'service');
        const nearest = self.length ? self.reduce((a, b) => a.dist < b.dist ? a : b) : null;
        const byBrand = {};
        vis.forEach(i => { const k = brandLabel(i); byBrand[k] = byBrand[k] || { n: 0, color: colorOf(i) }; byBrand[k].n++; });
        el.innerHTML = `
            <div class="comp-stat"><b>${self.length}</b> ร้านสะดวกซัก${svc.length ? ` · <b>${svc.length}</b> ร้านซักรีด` : ''}</div>
            ${nearest ? `<div style="color:#94a3b8;font-size:0.72rem;margin-bottom:4px">ใกล้สุด: ${esc(shortName(nearest))} — ${fmtDist(nearest.dist)}</div>` : ''}
            <div class="comp-legend">${Object.entries(byBrand).map(([k, v]) =>
                `<span><i style="background:${v.color}"></i>${esc(k)} ${v.n}</span>`).join('')}</div>`;
    }

    function renderList(vis) {
        const el = $('comp-list');
        el.innerHTML = vis.map((it, idx) => `
            <div class="comp-item" data-id="${esc(it.id)}">
                <span class="comp-num" style="background:${colorOf(it)}">${idx + 1}</span>
                <div class="comp-info">
                    <div class="comp-name">${esc(it.name)}${it.manual ? ' <small>(เพิ่มเอง)</small>' : ''}</div>
                    <div class="comp-meta">${fmtDist(it.dist)} · ${esc(brandLabel(it))}${it.rating ? ` · ⭐${it.rating}` : ''}</div>
                </div>
                <button class="comp-del" title="ตัดออก (ไม่ใช่คู่แข่ง)">✕</button>
            </div>`).join('');
        el.querySelectorAll('.comp-item').forEach(row => {
            const it = items.find(i => String(i.id) === row.dataset.id);
            if (!it) return;
            row.addEventListener('click', e => {
                if (e.target.closest('.comp-del')) return;
                map.setView(it.latlng, Math.max(map.getZoom(), 17));
                if (it._marker) it._marker.openPopup();
            });
            row.querySelector('.comp-del').addEventListener('click', () => {
                items = items.filter(i => i !== it);
                render(false);
            });
        });
        $('comp-actions').style.display = (items.length || center) ? 'flex' : 'none';
    }

    // ---------- manual add ----------
    function toggleAddMode() {
        const h = hook();
        if (!h) return;
        map = h.getMap();
        if (!center) {
            const pin = h.getSearchPin();
            center = pin ? pin.getLatLng() : map.getCenter();
        }
        addMode = !addMode;
        const btn = $('btn-comp-add');
        if (addMode) {
            h.deactivateAllModes();
            btn.classList.add('active');
            btn.textContent = '📌 คลิกตำแหน่งร้านบนแผนที่...';
            map.getContainer().style.cursor = 'crosshair';
            map.once('click', onAddClick);
            status('คลิกตำแหน่งร้านคู่แข่งบนแผนที่');
        } else {
            map.off('click', onAddClick);
            resetAddBtn();
        }
    }
    function resetAddBtn() {
        addMode = false;
        const btn = $('btn-comp-add');
        btn.classList.remove('active');
        btn.textContent = '📌 เพิ่มคู่แข่งเอง';
        if (map) map.getContainer().style.cursor = '';
    }
    function onAddClick(e) {
        resetAddBtn();
        const name = (window.prompt('ชื่อร้านคู่แข่ง', 'ร้านสะดวกซัก') || '').trim();
        if (!name) return;
        const { brand, cat } = classify(name, []);
        items.push({
            id: 'manual_' + Date.now(), name, address: '', latlng: e.latlng,
            dist: center.distanceTo(e.latlng), rating: null, reviews: 0, url: '',
            brand, cat, manual: true
        });
        render(false);
        status(`เพิ่ม "${name}" แล้ว — ห่าง ${fmtDist(center.distanceTo(e.latlng))}`);
    }

    // ---------- copy / clear ----------
    function copySummary() {
        const vis = visibleItems().filter(i => !(i.brand && i.brand.ours));
        const lines = [`คู่แข่งในรัศมี 1 กม.: ${vis.length} ร้าน`];
        vis.forEach((it, idx) => lines.push(`${idx + 1}. ${it.name} (${brandLabel(it)}) – ${fmtDist(it.dist)}`));
        if (center) lines.push(`จุดที่สนใจ: ${center.lat.toFixed(6)}, ${center.lng.toFixed(6)}`);
        const text = lines.join('\n');
        const done = () => status('📋 คัดลอกรายชื่อคู่แข่งแล้ว — วางในสไลด์ได้เลย');
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(done).catch(() => { window.prompt('คัดลอกข้อความนี้', text); });
        } else {
            window.prompt('คัดลอกข้อความนี้', text);
        }
    }

    function clearAll() {
        items = [];
        center = null;
        if (layer) layer.clearLayers();
        $('comp-list').innerHTML = '';
        $('comp-summary').innerHTML = '';
        $('comp-actions').style.display = 'none';
        status('ล้างข้อมูลคู่แข่งแล้ว');
    }

    // export for survey DB
    function exportData() {
        if (!center || !items.length) return null;
        return {
            radius_m: RADIUS_M,
            center: { lat: +center.lat.toFixed(6), lon: +center.lng.toFixed(6) },
            items: visibleItems().map(i => ({
                name: i.name, brand: brandLabel(i), category: i.cat,
                lat: +i.latlng.lat.toFixed(6), lon: +i.latlng.lng.toFixed(6),
                distance_m: Math.round(i.dist), rating: i.rating, reviews: i.reviews,
                place_id: i.manual ? null : i.id
            }))
        };
    }
    window.RC_COMPETITORS = { export: exportData };

    // ---------- wire UI ----------
    document.addEventListener('DOMContentLoaded', () => {
        const b = $('btn-comp-search');
        if (!b) return;
        b.addEventListener('click', runSearch);
        $('btn-comp-add').addEventListener('click', toggleAddMode);
        $('btn-comp-copy').addEventListener('click', copySummary);
        $('btn-comp-clear').addEventListener('click', clearAll);
        $('comp-show-labels').addEventListener('change', e => { showLabels = e.target.checked; render(false); });
        $('comp-show-service').addEventListener('change', e => { showService = e.target.checked; render(false); });
    });
})();

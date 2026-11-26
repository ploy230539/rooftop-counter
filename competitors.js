// ===== Competitor Map — ร้านสะดวกซักคู่แข่งรอบจุดที่สนใจ (Google Places) =====
// Copyright (c) 2025-2026 Kanyarat Saosomphop. All rights reserved.
//
// ใช้หมุดแดง (จุดที่ค้นหา) เป็นศูนย์กลาง ถ้าไม่มีหมุดใช้กลางจอ แล้วค้นร้านซักผ้า
// ในรัศมี 1 กม. จาก Google Places → แสดงทุกร้านให้คนตรวจประเภทเอง →
// กด "บันทึกผลตรวจ" แล้วระบบจำไว้ ครั้งหน้าเจอร้านเดิมจะใช้ประเภทที่จำไว้
(function () {
    const RADIUS_M = 1000;   // รัศมีค้นหาคู่แข่ง (คงที่ 1 กม.)

    // คำค้นเพิ่มเติม (นอกจาก type=laundry) — แต่ละคำ = 1 request ของ Places API
    const TEXT_QUERIES = ['ร้านสะดวกซัก', 'ซักผ้าหยอดเหรียญ', 'laundromat'];

    // แบรนด์ที่รู้จัก — เพิ่ม/แก้ได้ (match จากชื่อร้าน)
    const BRANDS = [
        { key: '24wash',     label: '24WASH (ของเรา)', re: /24\s*-?\s*wash/i,             color: '#f97316', ours: true },
        { key: 'otteri',     label: 'Otteri',          re: /otteri|ออตเตอรี่|อ๊อตเตอรี่/i, color: '#0ea5e9' },
        { key: 'washxpress', label: 'WashXpress',      re: /wash\s*x\s*press|วอชเอ็กซ์/i,  color: '#2563eb' },
        { key: 'codeclean',  label: 'Code Clean',      re: /code\s*clean/i,                color: '#8b5cf6' },
        { key: 'washoff',    label: 'Wash Off',        re: /wash\s*off/i,                  color: '#14b8a6' },
        { key: 'easywash',   label: 'Easy Wash & Dry', re: /easy\s*wash/i,                 color: '#22c55e' },
        { key: 'mquan',      label: 'Mquan',           re: /mquan/i,                       color: '#eab308' },
        { key: 'laundrybar', label: 'Laundry Bar',     re: /laundry\s*bar/i,               color: '#ec4899' }
    ];
    // ร้านบริการ (ส่งซัก/รับฝาก)
    const SERVICE_RE = /ซักรีด|ซัก\s*อบ\s*รีด|ซักแห้ง|รีดผ้า|dry\s*-?\s*clean|ironing|locker|ล็อกเกอร์|ล็อคเกอร์|office\s*cleaning|ทำความสะอาด|cleaning\s*service|รับ\s*-?\s*ส่ง/i;
    // กฎจากพลอย: ชื่อมี Laundry / Wash / สะดวกซัก (+ ลอนดรี ภาษาไทย) = สะดวกซักเสมอ
    // ชนะคำร้านซักรีด — เช่น "Siripong Laundry ศิริพงษ์ซักแห้ง" ก็นับเป็นสะดวกซัก
    const PRIORITY_SELF_RE = /laundry|laundromat|wash|สะดวกซัก|ลอนดรี/i;
    // คำอื่นที่บอกว่าเป็นร้านสะดวกซัก (เช็คหลังคำร้านซักรีด)
    const SELF_RE = /หยอดเหรียญ|ซัก\s*อบ(?!\s*รีด)|coin|self\s*-?\s*service|24\s*(ชม|ชั่วโมง|hr|hours?|h\b)|เครื่องซักผ้า/i;
    // ไม่ใช่ร้านซักผ้า (คำว่า wash ชนกับร้านล้างรถ) → ตัดทิ้ง
    const NOT_LAUNDRY_RE = /car\s*-?\s*wash|ล้างรถ|คาร์แคร์|car\s*care|ล้างแอร์/i;

    // ประเภทร้าน — 'not' = คนตรวจแล้วว่าไม่ใช่คู่แข่ง (ไม่ขึ้นแผนที่ แต่ยังอยู่ในรายการให้แก้กลับได้)
    const CAT_INFO = {
        self:    { label: 'สะดวกซักอื่นๆ',    opt: '✅ สะดวกซัก',      color: '#ef4444' },
        unknown: { label: 'ซักผ้า (ไม่ระบุ)',  opt: '🟠 ไม่ระบุ',       color: '#f59e0b' },
        service: { label: 'ซักรีด/ซักแห้ง',    opt: '⚪ ซักรีด',        color: '#64748b' },
        not:     { label: 'ไม่ใช่คู่แข่ง',      opt: '❌ ไม่ใช่คู่แข่ง', color: '#334155' }
    };

    // ความจำผลตรวจ (เก็บในเบราว์เซอร์เครื่องนี้)
    // { [placeId]: { cat, name, at, manual?, lat?, lng? } }
    const LABEL_KEY = 'rc-competitor-labels-v1';

    let map = null;
    let layer = null;           // L.LayerGroup ของคู่แข่งทั้งหมด
    let center = null;          // L.LatLng ที่ใช้ค้นล่าสุด
    // { id, name, address, latlng, dist, rating, reviews, url, brand, autoCat, cat, remembered, dirty, manual }
    let items = [];
    let labels = loadLabels();
    let showLabels = true;
    let showService = true;
    let showUnknown = true;
    let addMode = false;
    let busy = false;

    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const fmtDist = m => m >= 1000 ? (m / 1000).toFixed(2) + ' กม.' : Math.round(m) + ' ม.';

    function hook() { return window.RC_MAP || null; }
    function status(msg) { const h = hook(); if (h) h.showStatus(msg); }

    // ---------- memory ----------
    function loadLabels() {
        try { return JSON.parse(localStorage.getItem(LABEL_KEY)) || {}; } catch (e) { return {}; }
    }
    function storeLabels() {
        try { localStorage.setItem(LABEL_KEY, JSON.stringify(labels)); return true; } catch (e) { return false; }
    }

    // ---------- classification ----------
    function classify(name) {
        const brand = BRANDS.find(b => b.re.test(name || '')) || null;
        let cat;
        if (brand) cat = 'self';
        else if (PRIORITY_SELF_RE.test(name || '')) cat = 'self';
        else if (SERVICE_RE.test(name || '')) cat = 'service';
        else if (SELF_RE.test(name || '')) cat = 'self';
        else cat = 'unknown';
        return { brand, cat };
    }
    function colorOf(it) {
        if (it.brand && it.cat === 'self') return it.brand.color;
        return CAT_INFO[it.cat].color;
    }
    function brandLabel(it) {
        if (it.brand && it.cat === 'self') return it.brand.label;
        return CAT_INFO[it.cat].label;
    }
    const isOurs = it => !!(it.brand && it.brand.ours);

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
            url: p.googleMapsURI || ('https://www.google.com/maps/place/?q=place_id:' + p.id)
        };
    }
    function fromLegacy(r) {
        if (!r || !r.geometry) return null;
        if (r.business_status === 'CLOSED_PERMANENTLY') return null;
        return {
            id: r.place_id, name: r.name || '(ไม่มีชื่อ)', address: r.formatted_address || r.vicinity || '',
            latlng: L.latLng(r.geometry.location.lat(), r.geometry.location.lng()),
            rating: r.rating || null, reviews: r.user_ratings_total || 0,
            url: 'https://www.google.com/maps/place/?q=place_id:' + r.place_id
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

    // ---------- build item (apply memory) ----------
    function makeItem(p, manual) {
        const { brand, cat: autoCat } = classify(p.name);
        const mem = labels[p.id];
        return Object.assign(p, {
            dist: center.distanceTo(p.latlng),
            brand, autoCat,
            cat: mem ? mem.cat : autoCat,
            remembered: !!mem,
            dirty: false,
            manual: !!manual
        });
    }

    // ---------- main search ----------
    async function runSearch() {
        const h = hook();
        if (!h || busy) return;
        map = h.getMap();
        if (!map) return;
        if (unsavedCount() && !window.confirm('มีผลตรวจที่ยังไม่ได้บันทึก — ค้นหาใหม่จะทิ้งการแก้ไขนั้น ต่อเลยไหม?')) return;
        const pin = h.getSearchPin();
        center = pin ? pin.getLatLng() : map.getCenter();

        busy = true;
        const btn = $('btn-comp-search');
        btn.disabled = true;
        btn.textContent = '⏳ กำลังค้นหาคู่แข่ง...';
        $('comp-summary').innerHTML = '<span style="color:#94a3b8">กำลังค้นหาจาก Google Places...</span>';

        try {
            const raw = await fetchPlaces(center);
            const seen = new Map();
            raw.forEach(p => {
                if (seen.has(p.id)) return;
                if (center.distanceTo(p.latlng) > RADIUS_M) return;
                if (NOT_LAUNDRY_RE.test(p.name)) return;
                seen.set(p.id, makeItem(p, false));
            });
            // ร้านที่เคยเพิ่มเองและจำไว้ ถ้าอยู่ในรัศมีให้ใส่กลับมาด้วย
            Object.entries(labels).forEach(([id, m]) => {
                if (!m.manual || seen.has(id)) return;
                const ll = L.latLng(m.lat, m.lng);
                if (center.distanceTo(ll) > RADIUS_M) return;
                seen.set(id, makeItem({ id, name: m.name, address: '', latlng: ll, rating: null, reviews: 0, url: '' }, true));
            });
            items = [...seen.values()];
            render(true);
            const n = items.length, mem = items.filter(i => i.remembered).length;
            status(n ? `🧺 พบร้านซักผ้า ${n} ร้านในรัศมี 1 กม.${mem ? ` (จำประเภทไว้แล้ว ${mem} ร้าน)` : ''}` : '🧺 ไม่พบร้านซักผ้าในรัศมี 1 กม. (จาก Google)');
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

    // ทุกร้าน (รวม "ไม่ใช่คู่แข่ง") — ใช้ในรายการให้คนตรวจ
    function allSorted() { return items.slice().sort((a, b) => a.dist - b.dist); }
    // ร้านที่ขึ้นแผนที่ / นับ / คัดลอก
    function shownOnMap(it) {
        if (it.cat === 'not') return false;
        if (!showService && it.cat === 'service') return false;
        if (!showUnknown && it.cat === 'unknown') return false;
        return true;
    }
    function mapItems() { return allSorted().filter(shownOnMap); }
    function unsavedCount() { return items.filter(i => i.dirty).length; }

    // ---------- rendering ----------
    function ensureLayer() {
        if (!layer) layer = L.layerGroup().addTo(map);
        return layer;
    }

    function render(fit) {
        if (!map || !center) return;
        ensureLayer().clearLayers();

        // 1 km boundary + center star
        L.circle(center, {
            radius: RADIUS_M, color: '#dc2626', weight: 2.5,
            fillColor: '#dc2626', fillOpacity: 0.04, interactive: false
        }).addTo(layer);
        L.marker(center, {
            icon: L.divIcon({ className: 'comp-center', html: '★', iconSize: [34, 34], iconAnchor: [17, 17] }),
            zIndexOffset: 1000, interactive: false
        }).addTo(layer);
        const north = L.latLng(center.lat + RADIUS_M / 111320, center.lng);
        L.marker(north, {
            icon: L.divIcon({ className: 'comp-radius-label', html: '1 กม.', iconSize: [50, 20], iconAnchor: [25, 10] }),
            interactive: false
        }).addTo(layer);

        items.forEach(it => { it._marker = null; it._num = null; });
        mapItems().forEach((it, idx) => {
            it._num = idx + 1;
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
            m.bindPopup(popupHtml(it));
            it._marker = m;
        });

        renderList();
        renderSummary();
        renderMemory();
        if (fit && map.getSize().x > 0) {
            map.stop();   // ยกเลิก flyTo ที่ค้างจากการค้นหาสถานที่ ไม่งั้นจะทับการซูม
            map.fitBounds(center.toBounds(RADIUS_M * 2), { padding: [20, 20], animate: false });
        }
    }

    function shortName(it) {
        const n = it.name || '';
        return n.length > 28 ? n.slice(0, 27) + '…' : n;
    }

    function popupHtml(it) {
        const stars = it.rating ? `⭐ ${it.rating} (${it.reviews} รีวิว)<br>` : '';
        const link = it.url ? `<a href="${esc(it.url)}" target="_blank" rel="noopener">เปิดใน Google Maps ↗</a>` : '<i>เพิ่มเอง</i>';
        return `<b>${it._num || ''}. ${esc(it.name)}</b><br>
            <span style="color:${colorOf(it)};font-weight:600">${esc(brandLabel(it))}</span><br>
            📏 ห่างจากจุดที่สนใจ <b>${fmtDist(it.dist)}</b><br>
            ${stars}${it.address ? esc(it.address) + '<br>' : ''}${link}`;
    }

    function renderSummary() {
        const el = $('comp-summary');
        if (!items.length) {
            el.innerHTML = '<span style="color:#94a3b8">ไม่พบร้านซักผ้าในรัศมี 1 กม. — ถ้าเห็นร้านใน Google Maps ให้กด "เพิ่มคู่แข่งเอง"</span>';
            return;
        }
        const all = items.filter(i => !isOurs(i));
        const cnt = c => all.filter(i => i.cat === c).length;
        const selfList = all.filter(i => i.cat === 'self');
        const nearest = selfList.length ? selfList.reduce((a, b) => a.dist < b.dist ? a : b) : null;
        const parts = [`<b>${cnt('self')}</b> สะดวกซัก`];
        if (cnt('unknown')) parts.push(`<b style="color:#fbbf24">${cnt('unknown')}</b> ไม่ระบุ`);
        if (cnt('service')) parts.push(`<b style="color:#94a3b8">${cnt('service')}</b> ซักรีด`);
        if (cnt('not')) parts.push(`<b style="color:#64748b">${cnt('not')}</b> ไม่ใช่`);
        const unchecked = items.filter(i => !i.remembered && !i.dirty && i.cat !== 'unknown').length;
        const dirty = unsavedCount();
        el.innerHTML = `
            <div class="comp-stat">${parts.join(' · ')}</div>
            ${nearest ? `<div style="color:#94a3b8;font-size:0.72rem;margin-bottom:4px">สะดวกซักใกล้สุด: ${esc(shortName(nearest))} — ${fmtDist(nearest.dist)}</div>` : ''}
            <div style="font-size:0.7rem;color:#cbd5e1;margin-bottom:2px">
                ✔ จำไว้แล้ว ${items.filter(i => i.remembered && !i.dirty).length} · 🤖 ระบบเดา ${unchecked}${cnt('unknown') ? ` · 🟠 รอตรวจ ${cnt('unknown')}` : ''}${dirty ? ` · <span style="color:#fbbf24">✎ แก้ยังไม่บันทึก ${dirty}</span>` : ''}
            </div>`;
        const save = $('btn-comp-save');
        const toSave = items.filter(i => i.cat !== 'unknown').length;
        save.disabled = !toSave;
        save.textContent = dirty || unchecked
            ? `💾 ตรวจแล้ว — บันทึกจดจำ ${toSave} ร้าน`
            : '✔ บันทึกผลตรวจครบแล้ว';
    }

    function renderList() {
        const el = $('comp-list');
        el.innerHTML = allSorted().map(it => {
            const tag = it.dirty ? '<span class="comp-tag dirty">✎ ยังไม่บันทึก</span>'
                : it.remembered ? '<span class="comp-tag mem">✔ จำไว้</span>'
                : '<span class="comp-tag auto">🤖 ระบบเดา</span>';
            const opts = Object.entries(CAT_INFO).map(([k, v]) =>
                `<option value="${k}"${k === it.cat ? ' selected' : ''}>${v.opt}</option>`).join('');
            return `
            <div class="comp-item${it.cat === 'not' || !shownOnMap(it) ? ' off' : ''}" data-id="${esc(it.id)}">
                <span class="comp-num" style="background:${colorOf(it)}">${it._num || '–'}</span>
                <div class="comp-info">
                    <div class="comp-name" title="${esc(it.name)}">${esc(it.name)}${it.manual ? ' <small>(เพิ่มเอง)</small>' : ''}</div>
                    <div class="comp-meta">${fmtDist(it.dist)}${it.brand && it.cat === 'self' ? ' · ' + esc(it.brand.label) : ''}${it.rating ? ` · ⭐${it.rating}` : ''} ${tag}</div>
                </div>
                <select class="comp-cat" title="ตรวจประเภทร้าน">${opts}</select>
            </div>`;
        }).join('');
        el.querySelectorAll('.comp-item').forEach(row => {
            const it = items.find(i => String(i.id) === row.dataset.id);
            if (!it) return;
            row.addEventListener('click', e => {
                if (e.target.closest('.comp-cat')) return;
                map.setView(it.latlng, Math.max(map.getZoom(), 17));
                if (it._marker) it._marker.openPopup();
            });
            row.querySelector('.comp-cat').addEventListener('change', e => {
                it.cat = e.target.value;
                const saved = labels[it.id];
                it.dirty = saved ? saved.cat !== it.cat : true;
                render(false);
            });
        });
        $('comp-actions').style.display = (items.length || center) ? 'flex' : 'none';
        $('comp-review').style.display = items.length ? 'block' : 'none';
        $('btn-comp-save').style.display = items.length ? 'block' : 'none';
    }

    function renderMemory() {
        const el = $('comp-memory');
        if (!el) return;
        const n = Object.keys(labels).length;
        el.innerHTML = n
            ? `🧠 จำประเภทร้านไว้ ${n} ร้าน (ในเบราว์เซอร์เครื่องนี้) · <a href="#" id="comp-forget">ล้างความจำ</a>`
            : '🧠 ยังไม่ได้จำร้านไหน — ตรวจประเภทแล้วกดบันทึก ระบบจะจำไว้ใช้ครั้งหน้า';
        const f = $('comp-forget');
        if (f) f.addEventListener('click', e => {
            e.preventDefault();
            if (!window.confirm(`ล้างความจำประเภทร้านทั้งหมด ${n} ร้าน?`)) return;
            labels = {};
            storeLabels();
            items.forEach(i => { i.remembered = false; i.dirty = false; });
            render(false);
            status('ล้างความจำแล้ว');
        });
    }

    // ---------- save (remember) ----------
    // คนตรวจรายการแล้ว → จำประเภทของทุกร้านในรายการตอนนี้
    function commit() {
        if (!items.length) return 0;
        const now = new Date().toISOString();
        let n = 0;
        items.forEach(it => {
            it.dirty = false;
            // "ไม่ระบุ" ไม่ใช่การตัดสินใจ → ไม่จำ ให้ขึ้นเป็น "ระบบเดา" รอตรวจครั้งหน้า
            if (it.cat === 'unknown') { delete labels[it.id]; it.remembered = false; return; }
            n++;
            const rec = { cat: it.cat, name: it.name, at: now };
            if (it.manual) Object.assign(rec, { manual: true, lat: +it.latlng.lat.toFixed(6), lng: +it.latlng.lng.toFixed(6) });
            labels[it.id] = rec;
            it.remembered = true;
        });
        const ok = storeLabels();
        render(false);
        return ok ? n : -1;
    }
    function saveReview() {
        const n = commit();
        if (n > 0) status(`💾 บันทึกผลตรวจแล้ว — จำประเภทร้านไว้ ${n} ร้าน ครั้งหน้าเจอร้านเดิมจะใช้ประเภทนี้`);
        else if (n < 0) status('⚠️ บันทึกความจำไม่ได้ (เบราว์เซอร์ปิดการเก็บข้อมูล / โหมดไม่ระบุตัวตน)');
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
        const it = makeItem({ id: 'manual_' + Date.now(), name, address: '', latlng: e.latlng, rating: null, reviews: 0, url: '' }, true);
        if (it.cat === 'unknown') it.cat = 'self';   // เพิ่มเอง = ยืนยันแล้วว่าเป็นคู่แข่ง
        it.dirty = true;
        items.push(it);
        render(false);
        status(`เพิ่ม "${name}" แล้ว — ห่าง ${fmtDist(it.dist)} (กดบันทึกผลตรวจเพื่อให้จำไว้)`);
    }

    // ---------- copy / clear ----------
    function copySummary() {
        const vis = mapItems().filter(i => !isOurs(i));
        const n = c => vis.filter(i => i.cat === c).length;
        const head = [`สะดวกซัก ${n('self')}`];
        if (n('unknown')) head.push(`ไม่ระบุประเภท ${n('unknown')}`);
        if (n('service')) head.push(`ซักรีด ${n('service')}`);
        const lines = [`คู่แข่งในรัศมี 1 กม.: ${vis.length} ร้าน (${head.join(' · ')})`];
        vis.forEach(it => lines.push(`${it._num}. ${it.name} (${brandLabel(it)}) – ${fmtDist(it.dist)}`));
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
        if (unsavedCount() && !window.confirm('มีผลตรวจที่ยังไม่ได้บันทึก — ล้างเลยไหม?')) return;
        items = [];
        center = null;
        if (layer) layer.clearLayers();
        $('comp-list').innerHTML = '';
        $('comp-summary').innerHTML = '';
        $('comp-actions').style.display = 'none';
        $('comp-review').style.display = 'none';
        $('btn-comp-save').style.display = 'none';
        status('ล้างข้อมูลคู่แข่งแล้ว (ความจำประเภทร้านยังอยู่)');
    }

    // export for survey DB
    function exportData() {
        if (!center || !items.length) return null;
        return {
            radius_m: RADIUS_M,
            center: { lat: +center.lat.toFixed(6), lon: +center.lng.toFixed(6) },
            items: allSorted().map(i => ({
                name: i.name, brand: brandLabel(i), category: i.cat,
                verified: i.remembered && !i.dirty,
                lat: +i.latlng.lat.toFixed(6), lon: +i.latlng.lng.toFixed(6),
                distance_m: Math.round(i.dist), rating: i.rating, reviews: i.reviews,
                place_id: i.manual ? null : i.id
            }))
        };
    }
    // map-mode.js เรียก commit() ตอนกด "บันทึกการนับนี้เข้าฐานข้อมูล" ด้วย
    window.RC_COMPETITORS = { export: exportData, commit };

    // ---------- wire UI ----------
    document.addEventListener('DOMContentLoaded', () => {
        const b = $('btn-comp-search');
        if (!b) return;
        b.addEventListener('click', runSearch);
        $('btn-comp-add').addEventListener('click', toggleAddMode);
        $('btn-comp-save').addEventListener('click', saveReview);
        $('btn-comp-copy').addEventListener('click', copySummary);
        $('btn-comp-clear').addEventListener('click', clearAll);
        $('comp-show-labels').addEventListener('change', e => { showLabels = e.target.checked; render(false); });
        $('comp-show-service').addEventListener('change', e => { showService = e.target.checked; render(false); });
        $('comp-show-unknown').addEventListener('change', e => { showUnknown = e.target.checked; render(false); });
        renderMemory();
    });
})();

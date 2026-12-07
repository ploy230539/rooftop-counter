// ===== Village finder — ค้นหาชื่อหมู่บ้านในรัศมีที่กำหนด (Google Places) =====
// Copyright (c) 2025-2026 Kanyarat Saosomphop. All rights reserved.
//
// ใช้หมุดแดง (จุดที่ค้นหา) เป็นศูนย์กลาง ถ้าไม่มีหมุดใช้กลางจอ → ค้นหมู่บ้าน/โครงการบ้าน
// จาก Google Places ในรัศมีที่ผู้ใช้ตั้งเอง (หน่วยเมตร) → แสดงบนแผนที่ + รายชื่อเรียงตามระยะ
(function () {
    const MIN_R = 100, MAX_R = 5000, DEFAULT_R = 1000;
    const TILE_M = 1500;      // ขนาดช่องย่อย — Google คืนได้สูงสุด 20 ที่/คำค้น จึงแบ่งพื้นที่ใหญ่เป็นช่อง
    const MAX_TILES_SIDE = 4; // สูงสุด 4×4 = 16 ช่อง
    // ค้นทุกช่องย่อย (คำหลัก)
    const TILE_QUERIES = ['หมู่บ้าน'];
    // ค้นครั้งเดียวทั้งวง (คำเสริม)
    const AREA_QUERIES = ['village', 'หมู่บ้านจัดสรร', 'โครงการบ้านเดี่ยว', 'ทาวน์โฮม'];

    // ---------- classification ----------
    const VILLAGE_STRONG_RE = /หมู่บ้าน|village|บ้านเดี่ยว|บ้านแฝด|ทาวน์โฮม|ทาวน์เฮ้าส์|ทาวน์เฮาส์|town\s*home|town\s*house|เคหะ|บ้านจัดสรร|โครงการบ้าน|ชุมชน/i;
    const CONDO_RE = /คอนโด|condo|อพาร์ท|อพาร์ต|apartment|แมนชั่น|mansion|หอพัก|dorm|ทาวเวอร์|tower|เซอร์วิส|serviced|residence|เรสซิเด|suites?\b|สวีท|place\b|เพลส|building|อาคาร|ตึก|court\b|คอร์ท|เฮาส์|เฮ้าส์|house\b/i;
    // บริษัท/บริการ — ไม่ใช่หมู่บ้าน แม้ชื่อมีคำว่าหมู่บ้านจัดสรร
    const COMPANY_RE = /บริษัท|บจก|จำกัด|company|limited|co\.,?\s*ltd|ตรวจบ้าน|รับบริหาร|นิติบุคคล|นายหน้า|consult|international|อินเตอร์เนชั่นแนล|property/i;
    const VILLAGE_WEAK_RE = /โครงการ|home|ville|วิลล์|วิลเลจ|park|พาร์ค|garden|การ์เด้น|นิเวศน์|ซิตี้|city|estate|เอสเตท|ลดาวัลย์|ชัยพฤกษ์|มัณฑนา|เศรษฐสิริ|สราญสิริ|บุราสิริ|พฤกษา|ศุภาลัย|แลนด์|เพอร์เฟค|perfect|พลีโน่|pleno|อินดี้|indy|บ้านกลาง|baan|โกลเด้น|golden|คาซ่า|casa|ไลโอ|lio|แกรนด์|grand|นันทวัน|ภัสสร|พฤกษ์/i;
    const NOT_VILLAGE_RE = /สำนักงานขาย|sales\s*office|ร้าน|ตลาด|โรงเรียน|วัด|คลินิก|โรงพยาบาล|ป้อม|ปั๊ม|7-?eleven|เซเว่น|ซูเปอร์|มาร์ท|mart|cafe|คาเฟ่|ป้ายรถ|bus\s*stop/i;
    const NOT_TYPES = ['restaurant', 'cafe', 'food', 'store', 'shopping_mall', 'supermarket', 'school', 'hospital',
        'bank', 'gas_station', 'car_wash', 'laundry', 'beauty_salon', 'gym', 'real_estate_agency', 'place_of_worship',
        'transit_station', 'bus_station', 'church', 'lodging', 'hotel'];
    const CONDO_TYPES = ['apartment_building', 'apartment_complex', 'condominium_complex'];

    const CAT_INFO = {
        village: { label: 'หมู่บ้าน/บ้านจัดสรร', color: '#16a34a' },
        condo:   { label: 'คอนโด/อพาร์ตเมนต์',   color: '#8b5cf6' },
        other:   { label: 'อื่นๆ (อาจไม่ใช่หมู่บ้าน)', color: '#64748b' }
    };

    function classify(name, types) {
        const n = name || '', t = types || [];
        const strong = VILLAGE_STRONG_RE.test(n);
        const startsVillage = /^\s*(หมู่บ้าน|ชุมชน|village)/i.test(n);   // ขึ้นต้นแบบนี้ = หมู่บ้านแน่ๆ แม้มีคำว่า วัด/ตลาด
        if (COMPANY_RE.test(n)) return 'other';
        if (NOT_VILLAGE_RE.test(n) && !startsVillage) return 'other';
        if (t.some(x => NOT_TYPES.includes(x)) && !startsVillage) return 'other';
        if (strong) return 'village';
        if (CONDO_RE.test(n) || t.some(x => CONDO_TYPES.includes(x))) return 'condo';
        // Google ติด type housing_complex ให้ตึกเล็ก/บ้านเลขที่เยอะมาก → นับเป็นหมู่บ้านเฉพาะเมื่อชื่อบอกด้วย
        if (VILLAGE_WEAK_RE.test(n)) return 'village';
        return 'other';
    }

    let map = null, layer = null, center = null;
    let radius = DEFAULT_R;          // รัศมีที่แสดงอยู่
    let searchedRadius = 0;          // รัศมีที่ค้นจาก Google ไปแล้ว (ลดรัศมีได้โดยไม่ต้องค้นใหม่)
    let raw = [];                    // ผลดิบทั้งหมดจากการค้นล่าสุด (ภายใน searchedRadius)
    let items = [];                  // ผลที่อยู่ในรัศมีปัจจุบัน
    let removed = new Set();         // id ที่ผู้ใช้กด ✕ ซ่อน (เฉพาะรอบนี้)
    let showLabels = true, showCondo = false, showOther = false;
    let filterText = '';
    let busy = false;

    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const fmtDist = m => m >= 1000 ? (m / 1000).toFixed(2) + ' กม.' : Math.round(m) + ' ม.';
    const fmtR = m => m >= 1000 ? (+(m / 1000).toFixed(2)) + ' กม.' : m + ' ม.';
    const hook = () => window.RC_MAP || null;
    const status = msg => { const h = hook(); if (h) h.showStatus(msg); };

    function readRadius() {
        const v = Math.round(Number($('vil-radius').value));
        if (!isFinite(v) || v <= 0) return null;
        return Math.min(MAX_R, Math.max(MIN_R, v));
    }

    // ---------- Google Places ----------
    const FIELDS = ['id', 'displayName', 'location', 'formattedAddress', 'types', 'businessStatus', 'googleMapsURI'];

    function withTimeout(fn, ms) {
        return new Promise((resolve, reject) => {
            const t = setTimeout(() => reject(new Error('TIMEOUT')), ms);
            Promise.resolve().then(fn).then(v => { clearTimeout(t); resolve(v); }, e => { clearTimeout(t); reject(e); });
        });
    }
    function fromNew(p) {
        if (!p || !p.location || p.businessStatus === 'CLOSED_PERMANENTLY') return null;
        return {
            id: p.id, name: p.displayName || '(ไม่มีชื่อ)', address: p.formattedAddress || '', types: p.types || [],
            latlng: L.latLng(p.location.lat(), p.location.lng()),
            url: p.googleMapsURI || ('https://www.google.com/maps/place/?q=place_id:' + p.id)
        };
    }
    function fromLegacy(r) {
        if (!r || !r.geometry || r.business_status === 'CLOSED_PERMANENTLY') return null;
        return {
            id: r.place_id, name: r.name || '(ไม่มีชื่อ)', address: r.formatted_address || r.vicinity || '', types: r.types || [],
            latlng: L.latLng(r.geometry.location.lat(), r.geometry.location.lng()),
            url: 'https://www.google.com/maps/place/?q=place_id:' + r.place_id
        };
    }

    // สี่เหลี่ยมล้อมวงกลม (สำหรับ locationRestriction)
    function boundsAround(c, halfM) {
        const dLat = halfM / 111320, dLng = halfM / (111320 * Math.cos(c.lat * Math.PI / 180));
        return { south: c.lat - dLat, north: c.lat + dLat, west: c.lng - dLng, east: c.lng + dLng };
    }
    // แบ่งวงเป็นช่องย่อย ข้ามช่องที่อยู่นอกวงทั้งหมด
    function tilesFor(c, r) {
        const n = Math.min(MAX_TILES_SIDE, Math.max(1, Math.ceil(2 * r / TILE_M)));
        const size = 2 * r / n, out = [];
        for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
            const dy = -r + size * (i + 0.5), dx = -r + size * (j + 0.5);
            if (Math.hypot(dx, dy) > r + size * 0.7072) continue;
            const tc = L.latLng(c.lat + dy / 111320, c.lng + dx / (111320 * Math.cos(c.lat * Math.PI / 180)));
            out.push({ c: tc, half: size / 2 });
        }
        return out;
    }

    async function searchNew(lib, c, r) {
        const jobs = [];
        const text = (q, b) => jobs.push(withTimeout(() => lib.Place.searchByText({
            textQuery: q, fields: FIELDS, locationRestriction: b, maxResultCount: 20, language: 'th', region: 'th'
        }), 15000));
        tilesFor(c, r).forEach(t => TILE_QUERIES.forEach(q => text(q, boundsAround(t.c, t.half))));
        AREA_QUERIES.forEach(q => text(q, boundsAround(c, r)));
        // type housing_complex (ถ้า API รองรับ) — ถ้าไม่รองรับ allSettled จะข้ามไปเอง
        jobs.push(withTimeout(() => lib.Place.searchNearby({
            fields: FIELDS, includedTypes: ['housing_complex'], maxResultCount: 20,
            locationRestriction: { center: { lat: c.lat, lng: c.lng }, radius: Math.min(r, 50000) },
            language: 'th', region: 'th'
        }), 15000));
        const res = await Promise.allSettled(jobs);
        const ok = res.filter(x => x.status === 'fulfilled');
        if (!ok.length) throw res[0].reason || new Error('Places API (New) failed');
        const out = [];
        ok.forEach(x => (x.value.places || []).forEach(p => { const v = fromNew(p); if (v) out.push(v); }));
        return { places: out, requests: jobs.length };
    }

    function legacyCall(svc, req) {
        return new Promise((resolve, reject) => {
            svc.textSearch(req, (results, st) => {
                const S = google.maps.places.PlacesServiceStatus;
                if (st === S.OK) resolve(results || []);
                else if (st === S.ZERO_RESULTS) resolve([]);
                else reject(new Error(st));
            });
        });
    }
    async function searchLegacy(lib, c, r) {
        const svc = new lib.PlacesService(document.createElement('div'));
        const jobs = [];
        tilesFor(c, r).forEach(t => TILE_QUERIES.forEach(q => jobs.push(withTimeout(() => legacyCall(svc,
            { query: q, location: new google.maps.LatLng(t.c.lat, t.c.lng), radius: Math.round(t.half * 1.42), language: 'th' }), 15000))));
        AREA_QUERIES.forEach(q => jobs.push(withTimeout(() => legacyCall(svc,
            { query: q, location: new google.maps.LatLng(c.lat, c.lng), radius: r, language: 'th' }), 15000)));
        const res = await Promise.allSettled(jobs);
        const ok = res.filter(x => x.status === 'fulfilled');
        if (!ok.length) throw res[0].reason || new Error('Places API failed');
        const out = [];
        ok.forEach(x => x.value.forEach(p => { const v = fromLegacy(p); if (v) out.push(v); }));
        return { places: out, requests: jobs.length };
    }

    async function fetchVillages(c, r) {
        if (!window.google || !google.maps || !google.maps.importLibrary) throw new Error('NO_GOOGLE');
        const lib = await google.maps.importLibrary('places');
        try { return await searchNew(lib, c, r); }
        catch (eNew) {
            console.warn('villages: Places (New) failed, trying legacy', eNew);
            try { return await searchLegacy(lib, c, r); }
            catch (eOld) {
                const e = new Error('PLACES_DENIED');
                e.detail = (eNew && eNew.message) + ' / ' + (eOld && eOld.message);
                throw e;
            }
        }
    }

    // ---------- search ----------
    const normName = s => String(s || '').toLowerCase().replace(/\s+/g, '').replace(/^หมู่บ้าน/, '');

    async function runSearch() {
        const h = hook();
        if (!h || busy) return;
        map = h.getMap();
        if (!map) return;
        const r = readRadius();
        if (!r) { status(`⚠️ ใส่รัศมีเป็นตัวเลข ${MIN_R}–${MAX_R} เมตร`); return; }
        $('vil-radius').value = r;
        const pin = h.getSearchPin();
        center = pin ? pin.getLatLng() : map.getCenter();
        radius = r;

        busy = true;
        const btn = $('btn-vil-search');
        btn.disabled = true;
        btn.textContent = '⏳ กำลังค้นหาหมู่บ้าน...';
        $('vil-summary').innerHTML = '<span style="color:#94a3b8">กำลังค้นหาจาก Google Places...</span>';
        try {
            const { places } = await fetchVillages(center, r);
            const byId = new Map();
            places.forEach(p => {
                if (byId.has(p.id)) return;
                const d = center.distanceTo(p.latlng);
                if (d > r) return;
                byId.set(p.id, Object.assign(p, { dist: d, cat: classify(p.name, p.types) }));
            });
            // ชื่อเดียวกันห่างกัน < 150 ม. = ที่เดียวกัน (เก็บอันที่จัดประเภทดีกว่า)
            const list = [...byId.values()].sort((a, b) => a.dist - b.dist);
            const kept = [];
            list.forEach(p => {
                const dup = kept.find(k => normName(k.name) === normName(p.name) && k.latlng.distanceTo(p.latlng) < 150);
                if (!dup) kept.push(p);
            });
            raw = kept;
            searchedRadius = r;
            removed = new Set();
            applyRadius(true);
            const nV = items.filter(i => i.cat === 'village').length;
            status(nV ? `🏘️ พบหมู่บ้าน ${nV} แห่งในรัศมี ${fmtR(r)}` : `🏘️ ไม่พบหมู่บ้านในรัศมี ${fmtR(r)} (จาก Google)`);
        } catch (e) {
            let msg;
            if (e.message === 'NO_GOOGLE') msg = '⚠️ Google Maps ยังโหลดไม่เสร็จ — รอสักครู่แล้วลองใหม่';
            else if (e.message === 'PLACES_DENIED') msg = /referer|referrer/i.test(e.detail || '')
                ? '⚠️ key นี้ไม่อนุญาตเว็บนี้ (referrer) — เพิ่มโดเมนนี้ใน Google Cloud Console → Credentials'
                : '⚠️ เรียก Google Places ไม่ได้ — เช็คว่าเปิด "Places API (New)" และ billing ยังใช้งานได้';
            else msg = '⚠️ ค้นหาไม่สำเร็จ: ' + e.message;
            $('vil-summary').innerHTML = `<span style="color:#f87171">${esc(msg)}</span>`;
            status(msg);
        } finally {
            busy = false;
            btn.disabled = false;
            updateSearchBtn();
        }
    }

    // คัดผลดิบตามรัศมีปัจจุบัน (ลดรัศมีหลังค้นแล้ว ไม่ต้องเรียก Google ใหม่)
    function applyRadius(fit) {
        items = raw.filter(p => p.dist <= radius);
        render(fit);
    }

    // ---------- render ----------
    function shown(it) {
        if (removed.has(it.id)) return false;
        if (it.cat === 'condo' && !showCondo) return false;
        if (it.cat === 'other' && !showOther) return false;
        if (filterText && !it.name.toLowerCase().includes(filterText)) return false;
        return true;
    }
    const visible = () => items.filter(shown);
    const shortName = it => (it.name || '').length > 30 ? it.name.slice(0, 29) + '…' : it.name;

    function render(fit) {
        if (!map || !center) return;
        if (!layer) layer = L.layerGroup().addTo(map);
        layer.clearLayers();
        L.circle(center, {
            radius, color: '#16a34a', weight: 2.5, dashArray: '8 6',
            fillColor: '#16a34a', fillOpacity: 0.04, interactive: false
        }).addTo(layer);
        L.marker(center, {
            icon: L.divIcon({ className: 'vil-center', html: '★', iconSize: [30, 30], iconAnchor: [15, 15] }),
            zIndexOffset: 900, interactive: false
        }).addTo(layer);
        const south = L.latLng(center.lat - radius / 111320, center.lng);
        L.marker(south, {
            icon: L.divIcon({ className: 'vil-radius-label', html: fmtR(radius), iconSize: [64, 20], iconAnchor: [32, 10] }),
            interactive: false
        }).addTo(layer);

        items.forEach(it => { it._num = null; it._marker = null; });
        visible().forEach((it, idx) => {
            it._num = idx + 1;
            const color = CAT_INFO[it.cat].color;
            const m = L.marker(it.latlng, {
                icon: L.divIcon({ className: 'vil-marker', html: `<span style="background:${color}">${idx + 1}</span>`, iconSize: [26, 26], iconAnchor: [13, 13] }),
                zIndexOffset: 400
            }).addTo(layer);
            if (showLabels) m.bindTooltip(`🏘️ ${esc(shortName(it))} · ${fmtDist(it.dist)}`, {
                permanent: true, direction: 'right', offset: [12, 0], className: 'vil-tip'
            });
            m.bindPopup(`<b>${it._num}. ${esc(it.name)}</b><br>
                <span style="color:${color};font-weight:600">${CAT_INFO[it.cat].label}</span><br>
                📏 ห่างจากจุดที่สนใจ <b>${fmtDist(it.dist)}</b><br>
                ${it.address ? esc(it.address) + '<br>' : ''}<a href="${esc(it.url)}" target="_blank" rel="noopener">เปิดใน Google Maps ↗</a>`);
            it._marker = m;
        });

        renderList();
        renderSummary();
        if (fit && map.getSize().x > 0) {
            map.stop();
            map.fitBounds(center.toBounds(radius * 2), { padding: [20, 20], animate: false });
        }
    }

    function renderSummary() {
        const el = $('vil-summary');
        if (!items.length) {
            el.innerHTML = `<span style="color:#94a3b8">ไม่พบหมู่บ้านในรัศมี ${fmtR(radius)} — ลองขยายรัศมีแล้วค้นใหม่</span>`;
            return;
        }
        const cnt = c => items.filter(i => i.cat === c && !removed.has(i.id)).length;
        const near = items.find(i => i.cat === 'village' && !removed.has(i.id));
        el.innerHTML = `
            <div class="vil-stat"><b>${cnt('village')}</b> หมู่บ้าน · <span style="color:#a78bfa">${cnt('condo')} คอนโด/อพาร์ตเมนต์</span> · <span style="color:#94a3b8">${cnt('other')} อื่นๆ</span></div>
            <div style="color:#94a3b8;font-size:0.72rem">รัศมี ${fmtR(radius)}${near ? ` · ใกล้สุด: ${esc(shortName(near))} — ${fmtDist(near.dist)}` : ''}${removed.size ? ` · ซ่อนเอง ${removed.size}` : ''}</div>`;
    }

    function renderList() {
        const el = $('vil-list');
        const rows = items.filter(i => !removed.has(i.id)).filter(i => !filterText || i.name.toLowerCase().includes(filterText));
        el.innerHTML = rows.map(it => `
            <div class="comp-item${shown(it) ? '' : ' off'}" data-id="${esc(it.id)}">
                <span class="comp-num" style="background:${CAT_INFO[it.cat].color}">${it._num || '–'}</span>
                <div class="comp-info">
                    <div class="comp-name" title="${esc(it.name)}">${esc(it.name)}</div>
                    <div class="comp-meta">${fmtDist(it.dist)} · ${CAT_INFO[it.cat].label}</div>
                </div>
                <button class="comp-del" title="ซ่อนรายการนี้">✕</button>
            </div>`).join('');
        el.querySelectorAll('.comp-item').forEach(row => {
            const it = items.find(i => String(i.id) === row.dataset.id);
            if (!it) return;
            row.addEventListener('click', e => {
                if (e.target.closest('.comp-del')) { removed.add(it.id); render(false); return; }
                map.setView(it.latlng, Math.max(map.getZoom(), 17));
                if (it._marker) it._marker.openPopup();
            });
        });
        $('vil-actions').style.display = center ? 'flex' : 'none';
        $('vil-filter-row').style.display = items.length ? 'block' : 'none';
    }

    function updateSearchBtn() {
        const btn = $('btn-vil-search');
        if (busy) return;
        const r = readRadius() || radius;
        btn.textContent = `🔍 ค้นหาหมู่บ้านรัศมี ${fmtR(r)}`;
    }

    function onRadiusInput() {
        updateSearchBtn();
        document.querySelectorAll('.vil-preset').forEach(b => b.classList.toggle('active', +b.dataset.r === readRadius()));
    }
    // เปลี่ยนรัศมีหลังค้นแล้ว: ถ้าเล็กลง → คัดใหม่ทันที, ถ้าใหญ่ขึ้น → ต้องกดค้นใหม่
    function onRadiusChange() {
        const r = readRadius();
        if (!r) return;
        $('vil-radius').value = r;
        onRadiusInput();
        if (!center || !searchedRadius) return;
        if (r <= searchedRadius) { radius = r; applyRadius(true); }
        else status(`รัศมี ${fmtR(r)} ใหญ่กว่าที่ค้นไว้ (${fmtR(searchedRadius)}) — กด "ค้นหาหมู่บ้าน" อีกครั้ง`);
    }

    // ---------- copy / clear / export ----------
    function copyList() {
        const vis = visible();
        const lines = [`หมู่บ้านในรัศมี ${fmtR(radius)}: ${vis.filter(i => i.cat === 'village').length} แห่ง`];
        vis.forEach(it => lines.push(`${it._num}. ${it.name}${it.cat !== 'village' ? ` (${CAT_INFO[it.cat].label})` : ''} – ${fmtDist(it.dist)}`));
        if (center) lines.push(`จุดที่สนใจ: ${center.lat.toFixed(6)}, ${center.lng.toFixed(6)}`);
        const text = lines.join('\n');
        const done = () => status('📋 คัดลอกรายชื่อหมู่บ้านแล้ว');
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done).catch(() => window.prompt('คัดลอกข้อความนี้', text));
        else window.prompt('คัดลอกข้อความนี้', text);
    }

    function clearAll() {
        raw = []; items = []; center = null; searchedRadius = 0; removed = new Set();
        if (layer) layer.clearLayers();
        $('vil-list').innerHTML = '';
        $('vil-summary').innerHTML = '';
        $('vil-actions').style.display = 'none';
        $('vil-filter-row').style.display = 'none';
        status('ล้างข้อมูลหมู่บ้านแล้ว');
    }

    function exportData() {
        if (!center || !items.length) return null;
        return {
            radius_m: radius,
            center: { lat: +center.lat.toFixed(6), lon: +center.lng.toFixed(6) },
            items: visible().map(i => ({
                name: i.name, category: i.cat,
                lat: +i.latlng.lat.toFixed(6), lon: +i.latlng.lng.toFixed(6),
                distance_m: Math.round(i.dist), place_id: i.id
            }))
        };
    }
    window.RC_VILLAGES = { export: exportData };

    // ---------- wire UI ----------
    document.addEventListener('DOMContentLoaded', () => {
        if (!$('btn-vil-search')) return;
        $('btn-vil-search').addEventListener('click', runSearch);
        const inp = $('vil-radius');
        inp.addEventListener('input', onRadiusInput);
        inp.addEventListener('change', onRadiusChange);
        inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); onRadiusChange(); if (!center || readRadius() > searchedRadius) runSearch(); } });
        document.querySelectorAll('.vil-preset').forEach(b => b.addEventListener('click', () => { inp.value = b.dataset.r; onRadiusChange(); }));
        $('vil-filter').addEventListener('input', e => { filterText = e.target.value.trim().toLowerCase(); render(false); });
        $('vil-show-labels').addEventListener('change', e => { showLabels = e.target.checked; render(false); });
        $('vil-show-condo').addEventListener('change', e => { showCondo = e.target.checked; render(false); });
        $('vil-show-other').addEventListener('change', e => { showOther = e.target.checked; render(false); });
        $('btn-vil-copy').addEventListener('click', copyList);
        $('btn-vil-clear').addEventListener('click', clearAll);
        onRadiusInput();
    });
})();

// ===== Residences — หอพัก / อพาร์ตเมนต์ / คอนโด รอบจุด + จำนวนห้อง =====
// Copyright (c) 2025-2026 Kanyarat Saosomphop. All rights reserved.
//
// 1) ชื่อโครงการ: Google Places (หมุดแดงเป็นศูนย์กลาง ไม่มีหมุดใช้กลางจอ)
// 2) จำนวนห้อง: Google ไม่มีข้อมูลนี้ → ใช้ลำดับความน่าเชื่อถือ
//    กรอกเอง  >  OSM building:flats  >  ประเมิน = พื้นที่อาคาร(OSM) × ชั้น × 70% ÷ ขนาดห้อง
//    ค่าที่กรอก (ชั้น / ห้อง / ประเภท) จำไว้ในเบราว์เซอร์ทันที
(function () {
    const MIN_R = 100, MAX_R = 5000, DEFAULT_R = 1000;
    const TILE_M = 1000, MAX_TILES_SIDE = 4;
    const TILE_QUERIES = ['หอพัก', 'อพาร์ทเมนท์', 'คอนโด'];            // ค้นทุกช่องย่อย
    const AREA_QUERIES = ['apartment', 'condominium', 'แมนชั่น'];     // ค้นครั้งเดียวทั้งวง
    const NEARBY_TYPES = ['apartment_building', 'apartment_complex', 'condominium_complex'];
    const EFFICIENCY = 0.7;   // สัดส่วนพื้นที่ที่เป็นห้อง (หักทางเดิน ลิฟต์ บันได)
    const MEM_KEY = 'rc-residence-v1';   // { [placeId]: { cat?, floors?, rooms?, name, at } }

    const CAT_INFO = {
        dorm:      { label: 'หอพัก',       opt: '🛏️ หอพัก',      color: '#f97316', unit: 24 },
        apartment: { label: 'อพาร์ตเมนต์', opt: '🏢 อพาร์ตเมนต์', color: '#0ea5e9', unit: 30 },
        condo:     { label: 'คอนโด',       opt: '🏙️ คอนโด',      color: '#8b5cf6', unit: 35 },
        not:       { label: 'ไม่ใช่ที่พัก', opt: '❌ ไม่ใช่',      color: '#475569', unit: 0 }
    };

    const DORM_RE = /หอพัก|หอ\s*(หญิง|ชาย|ใน|นอก)|^หอ(?!ศิลป์|การค้า|สมุด|ประชุม|นาฬิกา|ไตร|ระฆัง)|dormitory|\bdorm\b/i;
    const CONDO_RE = /คอนโด|condo|ลุมพินี|lumpini|ไอดีโอ|ideo|แอสปาย|aspire|เดอะ\s*เบส|the\s*base|ริธึ่ม|rhythm|ไลฟ์|life\s|โนเบิล|noble|ศุภาลัย|supalai|พลัม|plum|ยู\s*ดีไลท์|u\s*delight|คิว\s*เฮ้าส์|q\s*house|ดิ\s*เอ็ม|the\s*room|เดอะ\s*รูม|ทาวเวอร์|tower/i;
    const APT_RE = /อพาร์ท|อพาร์ต|apartment|แมนชั่น|mansion|ห้องเช่า|ห้องพัก|เรสซิเดนซ์|เรสซิเด้นซ์|residence|เพลส|place|serviced|เซอร์วิส|เฮาส์|house|ville|วิลล์/i;
    const NOT_RE = /โรงแรม|hotel|hostel|โฮสเทล|resort|รีสอร์ท|สำนักงานขาย|sales\s*office|ร้าน|ตลาด|คลินิก|โรงเรียน|ซักผ้า|laundry|ซ่อม|นิติบุคคล(?!.*คอนโด)|ที่จอดรถ|parking/i;
    const NOT_TYPES = ['restaurant', 'cafe', 'food', 'store', 'school', 'hospital', 'bank', 'gas_station',
        'laundry', 'beauty_salon', 'gym', 'real_estate_agency', 'hotel', 'resort_hotel', 'hostel', 'parking'];

    // บริษัท/บริการ — ไม่ใช่ที่พักแน่นอน แม้ชื่อมีคำว่าคอนโด
    const COMPANY_RE = /บริษัท|บจก|จำกัด|company|limited|co\.,?\s*ltd|ตรวจบ้าน|รับบริหาร|รับฝาก|นายหน้า|agency|consult/i;
    // ประกาศปล่อยเช่ารายห้อง (Airbnb ฯลฯ) — ไม่ใช่ชื่อโครงการ
    const LISTING_RE = /bed\s*rooms?|\d\s*br\b|ห้องนอน|w\/|\bnear\b|spacious|luxur|cozy|cosy|\bview\b|walk\s*to|\bmins?\b|minutes?|\bpool\b|for\s*rent|ให้เช่า|ปล่อยเช่า|ขายดาวน์/i;
    const PLUS_CODE_RE = /^[23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{2,3}\b/i;
    const GENERIC_RE = /^\s*(คอนโด|คอนโดมิเนียม|อพาร์ทเมนท์|อพาร์ตเมนต์|อพาร์ทเม้นท์|หอพัก|ห้องพัก|ห้องเช่า|condo|condominium|apartment|dormitory)\s*$/i;
    const onlyForeign = n => /[぀-ヿ㐀-鿿가-힯]/.test(n) && !/[฀-๿A-Za-z]/.test(n);

    function classify(name, types) {
        const n = name || '', t = types || [];
        if (COMPANY_RE.test(n) || LISTING_RE.test(n) || PLUS_CODE_RE.test(n) || GENERIC_RE.test(n) || onlyForeign(n)) return 'not';
        if (/^\s*(หมู่บ้าน|ชุมชน)|ทาวน์โฮม|ทาวน์เฮ้าส์|ทาวน์เฮาส์|บ้านเดี่ยว|town\s*home/i.test(n)) return 'not';   // หมู่บ้าน → อยู่ในแผงหมู่บ้าน
        if (NOT_RE.test(n) && !DORM_RE.test(n) && !CONDO_RE.test(n)) return 'not';
        if (t.some(x => NOT_TYPES.includes(x)) && !DORM_RE.test(n) && !CONDO_RE.test(n) && !APT_RE.test(n)) return 'not';
        if (DORM_RE.test(n)) return 'dorm';
        if (CONDO_RE.test(n) || t.includes('condominium_complex')) return 'condo';
        if (APT_RE.test(n) || t.includes('apartment_building') || t.includes('apartment_complex')) return 'apartment';
        return 'not';
    }

    let map = null, layer = null, center = null;
    let radius = DEFAULT_R, searchedRadius = 0;
    let raw = [], items = [];
    let mem = loadMem();
    let showLabels = true, showNot = false;
    let busy = false, osmBusy = false;

    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const fmtDist = m => m >= 1000 ? (m / 1000).toFixed(2) + ' กม.' : Math.round(m) + ' ม.';
    const fmtR = m => m >= 1000 ? (+(m / 1000).toFixed(2)) + ' กม.' : m + ' ม.';
    const fmtN = n => Number(n).toLocaleString('th-TH');
    const hook = () => window.RC_MAP || null;
    const status = msg => { const h = hook(); if (h) h.showStatus(msg); };

    function loadMem() { try { return JSON.parse(localStorage.getItem(MEM_KEY)) || {}; } catch (e) { return {}; } }
    function storeMem() { try { localStorage.setItem(MEM_KEY, JSON.stringify(mem)); } catch (e) { status('⚠️ เบราว์เซอร์ไม่ให้เก็บข้อมูล — ค่าที่กรอกจะหายเมื่อปิดหน้า'); } }
    function readRadius() {
        const v = Math.round(Number($('res-radius').value));
        if (!isFinite(v) || v <= 0) return null;
        return Math.min(MAX_R, Math.max(MIN_R, v));
    }

    // ---------- Google Places ----------
    const FIELDS = ['id', 'displayName', 'location', 'formattedAddress', 'types', 'businessStatus', 'googleMapsURI', 'rating', 'userRatingCount'];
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
            latlng: L.latLng(p.location.lat(), p.location.lng()), rating: p.rating || null, reviews: p.userRatingCount || 0,
            url: p.googleMapsURI || ('https://www.google.com/maps/place/?q=place_id:' + p.id)
        };
    }
    function fromLegacy(r) {
        if (!r || !r.geometry || r.business_status === 'CLOSED_PERMANENTLY') return null;
        return {
            id: r.place_id, name: r.name || '(ไม่มีชื่อ)', address: r.formatted_address || r.vicinity || '', types: r.types || [],
            latlng: L.latLng(r.geometry.location.lat(), r.geometry.location.lng()), rating: r.rating || null, reviews: r.user_ratings_total || 0,
            url: 'https://www.google.com/maps/place/?q=place_id:' + r.place_id
        };
    }
    const mPerLng = lat => 111320 * Math.cos(lat * Math.PI / 180);
    function boundsAround(c, half) {
        const dLat = half / 111320, dLng = half / mPerLng(c.lat);
        return { south: c.lat - dLat, north: c.lat + dLat, west: c.lng - dLng, east: c.lng + dLng };
    }
    function tilesFor(c, r) {
        const n = Math.min(MAX_TILES_SIDE, Math.max(1, Math.ceil(2 * r / TILE_M)));
        const size = 2 * r / n, out = [];
        for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
            const dy = -r + size * (i + 0.5), dx = -r + size * (j + 0.5);
            if (Math.hypot(dx, dy) > r + size * 0.7072) continue;
            out.push({ c: L.latLng(c.lat + dy / 111320, c.lng + dx / mPerLng(c.lat)), half: size / 2 });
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
        jobs.push(withTimeout(() => lib.Place.searchNearby({
            fields: FIELDS, includedTypes: NEARBY_TYPES, maxResultCount: 20,
            locationRestriction: { center: { lat: c.lat, lng: c.lng }, radius: Math.min(r, 50000) },
            rankPreference: lib.SearchNearbyRankPreference ? lib.SearchNearbyRankPreference.DISTANCE : 'DISTANCE',
            language: 'th', region: 'th'
        }), 15000));
        const res = await Promise.allSettled(jobs);
        const ok = res.filter(x => x.status === 'fulfilled');
        if (!ok.length) throw res[0].reason || new Error('Places API (New) failed');
        const out = [];
        ok.forEach(x => (x.value.places || []).forEach(p => { const v = fromNew(p); if (v) out.push(v); }));
        return out;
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
        return out;
    }
    async function fetchPlaces(c, r) {
        if (!window.google || !google.maps || !google.maps.importLibrary) throw new Error('NO_GOOGLE');
        const lib = await google.maps.importLibrary('places');
        try { return await searchNew(lib, c, r); }
        catch (eNew) {
            console.warn('residences: Places (New) failed, trying legacy', eNew);
            try { return await searchLegacy(lib, c, r); }
            catch (eOld) {
                const e = new Error('PLACES_DENIED');
                e.detail = (eNew && eNew.message) + ' / ' + (eOld && eOld.message);
                throw e;
            }
        }
    }

    // ---------- OSM: รูปอาคาร / จำนวนชั้น / จำนวนห้อง ----------
    // เซิร์ฟเวอร์ OSM มักเต็มชั่วคราว → ลองหลายเซิร์ฟเวอร์ วน 3 รอบ เว้นช่วงห่างขึ้นเรื่อยๆ
    const OVERPASS_EPS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter',
        'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    async function overpass(query) {
        let last;
        for (let round = 0; round < 3; round++) {
            if (round) await sleep(round * 4000);
            for (const ep of OVERPASS_EPS) {
                try {
                    const res = await withTimeout(() => fetch(ep, {
                        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                        body: 'data=' + encodeURIComponent(query)
                    }), 30000);
                    if (!res.ok) { last = new Error('HTTP ' + res.status); continue; }
                    const text = await res.text();
                    if (text.trim()[0] !== '{') { last = new Error('ตอบกลับไม่ใช่ข้อมูล (เซิร์ฟเวอร์ขัดข้อง)'); continue; }
                    return JSON.parse(text).elements || [];
                } catch (e) { last = e; }
            }
        }
        throw last || new Error('Overpass ไม่ตอบ');
    }
    // พื้นที่ polygon (ตร.ม.) — ฉายเป็นระนาบรอบจุดแรก (แม่นพอสำหรับอาคาร)
    function ringArea(pts) {
        if (!pts || pts.length < 3) return 0;
        const lat0 = pts[0].lat, kx = mPerLng(lat0), ky = 111320;
        let a = 0;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
            a += (pts[j].lon * kx) * (pts[i].lat * ky) - (pts[i].lon * kx) * (pts[j].lat * ky);
        }
        return Math.abs(a / 2);
    }
    function inRing(lat, lon, pts) {
        let inside = false;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
            const a = pts[i], b = pts[j];
            if ((a.lat > lat) !== (b.lat > lat) && lon < (b.lon - a.lon) * (lat - a.lat) / (b.lat - a.lat) + a.lon) inside = !inside;
        }
        return inside;
    }
    function buildingFromEl(el) {
        let rings = [];
        if (el.type === 'way' && el.geometry) rings = [el.geometry];
        else if (el.type === 'relation' && el.members) rings = el.members.filter(m => m.role === 'outer' && m.geometry).map(m => m.geometry);
        if (!rings.length) return null;
        const t = el.tags || {};
        const levels = parseFloat(t['building:levels']) || (parseFloat(t.height) ? Math.round(parseFloat(t.height) / 3.2) : null);
        const flats = parseInt(t['building:flats'] || t.flats || t.rooms, 10) || null;
        let cLat = 0, cLon = 0, n = 0;
        rings[0].forEach(p => { cLat += p.lat; cLon += p.lon; n++; });
        return {
            osmId: el.type + '/' + el.id, rings, area: rings.reduce((s, r) => s + ringArea(r), 0),
            levels: levels && levels > 0 ? levels : null, flats, name: t.name || '', kind: t.building || '',
            c: L.latLng(cLat / n, cLon / n)
        };
    }
    // จับคู่อาคาร OSM กับโครงการ: อาคารที่มีจุดอยู่ข้างใน ไม่งั้นอาคารใหญ่ที่ใกล้สุดภายใน 45 ม.
    function matchBuilding(it, blds) {
        const lat = it.latlng.lat, lon = it.latlng.lng;
        const inside = blds.filter(b => b.rings.some(r => inRing(lat, lon, r)));
        if (inside.length) return inside.sort((a, b) => b.area - a.area)[0];
        const near = blds.map(b => ({ b, d: it.latlng.distanceTo(b.c) }))
            .filter(x => x.d < 45 && x.b.area >= 150)
            .sort((a, b) => (a.d - a.b.area / 50) - (b.d - b.b.area / 50));
        return near.length ? near[0].b : null;
    }
    // ดึงทีละชุด 25 โครงการ — query เล็กลง เซิร์ฟเวอร์รับง่ายขึ้น และชุดที่สำเร็จแสดงผลได้เลย
    async function enrichOSM(list) {
        const targets = list.filter(i => !i.osmChecked);
        if (!targets.length) return;
        osmBusy = true;
        targets.forEach(i => { i.osmFailed = false; });
        render(false);
        let failed = 0;
        for (let k = 0; k < targets.length; k += 25) {
            const chunk = targets.slice(k, k + 25);
            try {
                const parts = chunk.map(i => `way["building"](around:45,${i.latlng.lat.toFixed(6)},${i.latlng.lng.toFixed(6)});` +
                    `relation["building"](around:45,${i.latlng.lat.toFixed(6)},${i.latlng.lng.toFixed(6)});`).join('');
                const els = await overpass(`[out:json][timeout:40];(${parts});out tags geom;`);
                const blds = els.map(buildingFromEl).filter(Boolean);
                chunk.forEach(it => { it.osm = matchBuilding(it, blds); it.osmChecked = true; });
            } catch (e) {
                console.warn('residences: OSM failed', e);
                chunk.forEach(it => { it.osmFailed = true; });
                failed += chunk.length;
            }
            render(false);
        }
        osmBusy = false;
        if (failed) status(`⚠️ เซิร์ฟเวอร์ OSM ไม่ว่าง — ดึงข้อมูลอาคารไม่ได้ ${failed} โครงการ · กด "🔄 ลองดึงข้อมูลอาคารอีกครั้ง" หรือกรอกเอง`);
    }
    function retryOSM() {
        if (osmBusy) return;
        enrichOSM(items.filter(i => i.cat !== 'not')).then(() => render(false));
    }

    // ---------- จำนวนห้อง ----------
    function floorsOf(it) {
        const m = mem[it.id];
        if (m && m.floors) return { v: m.floors, src: 'manual' };
        if (it.osm && it.osm.levels) return { v: it.osm.levels, src: 'osm' };
        return null;
    }
    // คืน { rooms, src: manual|osm|estimate|null, note }
    function roomsOf(it) {
        const m = mem[it.id];
        if (m && m.rooms) return { rooms: m.rooms, src: 'manual', note: 'กรอกเอง' };
        if (it.osm && it.osm.flats) return { rooms: it.osm.flats, src: 'osm', note: 'จาก OSM' };
        const f = floorsOf(it);
        const unit = CAT_INFO[it.cat].unit;
        if (it.osm && it.osm.area && f && unit) {
            const resFloors = f.v >= 4 ? f.v - 1 : f.v;   // ตึก 4 ชั้นขึ้นไป หักชั้นล่าง (ล็อบบี้/จอดรถ)
            const rooms = Math.max(1, Math.round(it.osm.area * resFloors * EFFICIENCY / unit));
            return { rooms, src: 'estimate', note: `ประเมิน: ${fmtN(Math.round(it.osm.area))} ตร.ม. × ${f.v} ชั้น ÷ ${unit} ตร.ม./ห้อง` };
        }
        if (it.osm && it.osm.area) return { rooms: null, src: null, note: `พื้นที่อาคาร ${fmtN(Math.round(it.osm.area))} ตร.ม. — ใส่จำนวนชั้นเพื่อประเมิน` };
        if (osmBusy && !it.osmChecked) return { rooms: null, src: null, note: '⏳ กำลังหาข้อมูลอาคาร...' };
        if (it.osmFailed) return { rooms: null, src: null, note: '⚠️ ดึงข้อมูลอาคาร OSM ไม่สำเร็จ (เซิร์ฟเวอร์ไม่ว่าง) — ลองใหม่ หรือกรอกเอง' };
        return { rooms: null, src: null, note: 'ไม่พบรูปอาคารใน OSM — กรอกจำนวนห้องเอง' };
    }
    function roomsText(r) {
        if (!r.rooms) return '';
        return r.src === 'estimate' ? `≈ ${fmtN(r.rooms)} ห้อง` : `${fmtN(r.rooms)} ห้อง`;
    }

    // ---------- search ----------
    async function runSearch() {
        const h = hook();
        if (!h || busy) return;
        map = h.getMap();
        if (!map) return;
        const r = readRadius();
        if (!r) { status(`⚠️ ใส่รัศมีเป็นตัวเลข ${MIN_R}–${MAX_R} เมตร`); return; }
        $('res-radius').value = r;
        const pin = h.getSearchPin();
        center = pin ? pin.getLatLng() : map.getCenter();
        radius = r;
        busy = true;
        const btn = $('btn-res-search');
        btn.disabled = true;
        btn.textContent = '⏳ กำลังค้นหาที่พัก...';
        $('res-summary').innerHTML = '<span style="color:#94a3b8">กำลังค้นหาจาก Google Places...</span>';
        try {
            const places = await fetchPlaces(center, r);
            const byId = new Map();
            places.forEach(p => {
                if (byId.has(p.id)) return;
                const d = center.distanceTo(p.latlng);
                if (d > r) return;
                const auto = classify(p.name, p.types);
                const m = mem[p.id];
                byId.set(p.id, Object.assign(p, { dist: d, autoCat: auto, cat: m && m.cat ? m.cat : auto, osm: null, osmChecked: false }));
            });
            // ชื่อซ้ำ (เช่น "Sutti Mansion II" กับ "Sutti mansion2") ห่างกัน < 200 ม. = โครงการเดียวกัน
            const norm = s => String(s || '').toLowerCase().replace(/\biii\b/g, '3').replace(/\bii\b/g, '2')
                .replace(/^(the|เดอะ|ดิ)\s*/, '').replace(/[\s\-_.,()'"’]/g, '');
            const kept = [];
            [...byId.values()].sort((a, b) => a.dist - b.dist).forEach(p => {
                if (!kept.some(k => norm(k.name) === norm(p.name) && k.latlng.distanceTo(p.latlng) < 200)) kept.push(p);
            });
            raw = kept;
            searchedRadius = r;
            applyRadius(true);
            const n = items.filter(i => i.cat !== 'not').length;
            status(`🏢 พบหอพัก/อพาร์ตเมนต์/คอนโด ${n} แห่งในรัศมี ${fmtR(r)} — กำลังหาจำนวนชั้นจาก OSM...`);
            await enrichOSM(raw.filter(i => i.cat !== 'not'));
            render(false);
            const withRooms = items.filter(i => i.cat !== 'not' && roomsOf(i).rooms).length;
            const osmFail = items.filter(i => i.cat !== 'not' && i.osmFailed).length;
            status(osmFail
                ? `🏢 ${n} โครงการ · ⚠️ เซิร์ฟเวอร์ OSM ไม่ว่าง ดึงข้อมูลอาคารไม่ได้ ${osmFail} แห่ง — กด "🔄 ลองดึงข้อมูลอาคารอีกครั้ง" หรือกรอกเอง`
                : `🏢 ${n} โครงการ · มีตัวเลขห้อง ${withRooms} แห่ง${n - withRooms ? ` · อีก ${n - withRooms} แห่งให้กรอกชั้นหรือห้องเอง` : ''}`);
        } catch (e) {
            let msg;
            if (e.message === 'NO_GOOGLE') msg = '⚠️ Google Maps ยังโหลดไม่เสร็จ — รอสักครู่แล้วลองใหม่';
            else if (e.message === 'PLACES_DENIED') msg = /referer|referrer/i.test(e.detail || '')
                ? '⚠️ key นี้ไม่อนุญาตเว็บนี้ (referrer) — เพิ่มโดเมนนี้ใน Google Cloud Console → Credentials'
                : '⚠️ เรียก Google Places ไม่ได้ — เช็คว่าเปิด "Places API (New)" และ billing ยังใช้งานได้';
            else msg = '⚠️ ค้นหาไม่สำเร็จ: ' + e.message;
            $('res-summary').innerHTML = `<span style="color:#f87171">${esc(msg)}</span>`;
            status(msg);
        } finally {
            busy = false;
            btn.disabled = false;
            updateSearchBtn();
        }
    }
    function applyRadius(fit) {
        items = raw.filter(p => p.dist <= radius);
        render(fit);
    }

    // ---------- render ----------
    const shown = it => it.cat !== 'not' || showNot;
    const onMap = it => it.cat !== 'not';
    const shortName = it => (it.name || '').length > 28 ? it.name.slice(0, 27) + '…' : it.name;

    function render(fit) {
        if (!map || !center) return;
        if (!layer) layer = L.layerGroup().addTo(map);
        layer.clearLayers();
        L.circle(center, { radius, color: '#0ea5e9', weight: 2.5, dashArray: '4 6', fillColor: '#0ea5e9', fillOpacity: 0.04, interactive: false }).addTo(layer);
        L.marker(center, { icon: L.divIcon({ className: 'res-center', html: '★', iconSize: [30, 30], iconAnchor: [15, 15] }), zIndexOffset: 900, interactive: false }).addTo(layer);
        const east = L.latLng(center.lat, center.lng + radius / mPerLng(center.lat));
        L.marker(east, { icon: L.divIcon({ className: 'res-radius-label', html: fmtR(radius), iconSize: [64, 20], iconAnchor: [32, 10] }), interactive: false }).addTo(layer);

        items.forEach(it => { it._num = null; it._marker = null; });
        items.filter(onMap).forEach((it, idx) => {
            it._num = idx + 1;
            const color = CAT_INFO[it.cat].color, r = roomsOf(it);
            // วาดรูปอาคารที่ใช้คำนวณ (ถ้ามี)
            if (it.osm) it.osm.rings.forEach(ring => L.polygon(ring.map(p => [p.lat, p.lon]),
                { color, weight: 1.5, fillOpacity: 0.25, interactive: false }).addTo(layer));
            const m = L.marker(it.latlng, {
                icon: L.divIcon({ className: 'res-marker', html: `<span style="background:${color}">${idx + 1}</span>`, iconSize: [26, 26], iconAnchor: [13, 13] }),
                zIndexOffset: 450
            }).addTo(layer);
            if (showLabels) m.bindTooltip(`${esc(shortName(it))}${r.rooms ? ' · ' + roomsText(r) : ''}`, { permanent: true, direction: 'right', offset: [12, 0], className: 'res-tip' });
            const f = floorsOf(it);
            m.bindPopup(`<b>${it._num}. ${esc(it.name)}</b><br>
                <span style="color:${color};font-weight:600">${CAT_INFO[it.cat].label}</span> · 📏 ${fmtDist(it.dist)}<br>
                🚪 <b>${r.rooms ? roomsText(r) : 'ยังไม่ทราบจำนวนห้อง'}</b>${r.note ? `<br><small>${esc(r.note)}</small>` : ''}
                ${f ? `<br>🏢 ${f.v} ชั้น (${f.src === 'manual' ? 'กรอกเอง' : 'OSM'})` : ''}
                ${it.rating ? `<br>⭐ ${it.rating} (${it.reviews} รีวิว)` : ''}
                ${it.address ? '<br>' + esc(it.address) : ''}<br><a href="${esc(it.url)}" target="_blank" rel="noopener">เปิดใน Google Maps ↗</a>`);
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
        const el = $('res-summary');
        if (!center) { el.innerHTML = ''; return; }
        if (!items.length) { el.innerHTML = `<span style="color:#94a3b8">ไม่พบที่พักในรัศมี ${fmtR(radius)}</span>`; return; }
        const act = items.filter(onMap);
        const by = c => act.filter(i => i.cat === c);
        const sum = list => list.reduce((s, i) => s + (roomsOf(i).rooms || 0), 0);
        const known = act.filter(i => roomsOf(i).rooms);
        const est = act.filter(i => roomsOf(i).src === 'estimate').length;
        const line = c => { const l = by(c); if (!l.length) return ''; const s = sum(l); return `<span style="color:${CAT_INFO[c].color}">${CAT_INFO[c].label} <b>${l.length}</b>${s ? ` (${fmtN(s)} ห้อง)` : ''}</span>`; };
        el.innerHTML = `
            <div class="res-stat">${['dorm', 'apartment', 'condo'].map(line).filter(Boolean).join(' · ') || 'ไม่มีที่พักในรายการ'}</div>
            <div class="res-total">🚪 รวม <b>${fmtN(sum(act))}</b> ห้อง จาก ${known.length}/${act.length} โครงการ${est ? ` <span style="color:#94a3b8">(≈ ประเมิน ${est})</span>` : ''}</div>
            <div style="color:#94a3b8;font-size:0.7rem">รัศมี ${fmtR(radius)}${osmBusy ? ' · ⏳ กำลังดึงข้อมูลอาคาร OSM...' : ''}${act.length - known.length ? ` · ยังไม่มีตัวเลข ${act.length - known.length} แห่ง` : ''}</div>
            ${!osmBusy && act.some(i => i.osmFailed) ? `<button id="btn-res-retry" class="btn btn-outline-small" style="margin-top:6px">🔄 ลองดึงข้อมูลอาคารอีกครั้ง (${act.filter(i => i.osmFailed).length} โครงการ)</button>` : ''}`;
        const rb = $('btn-res-retry');
        if (rb) rb.addEventListener('click', retryOSM);
    }

    function renderList() {
        const el = $('res-list');
        el.innerHTML = items.filter(shown).map(it => {
            const r = roomsOf(it), m = mem[it.id] || {}, f = floorsOf(it);
            const opts = Object.entries(CAT_INFO).map(([k, v]) => `<option value="${k}"${k === it.cat ? ' selected' : ''}>${v.opt}</option>`).join('');
            const tag = r.src === 'manual' ? '<span class="comp-tag mem">✔ กรอกเอง</span>' : r.src === 'osm' ? '<span class="comp-tag mem">OSM</span>' : r.src === 'estimate' ? '<span class="comp-tag auto">≈ ประเมิน</span>' : '';
            return `
            <div class="res-item${it.cat === 'not' ? ' off' : ''}" data-id="${esc(it.id)}">
                <div class="res-row">
                    <span class="comp-num" style="background:${CAT_INFO[it.cat].color}">${it._num || '–'}</span>
                    <div class="comp-info">
                        <div class="comp-name" title="${esc(it.name)}">${esc(it.name)}</div>
                        <div class="comp-meta">${fmtDist(it.dist)}${r.rooms ? ` · <b class="res-rooms">${roomsText(r)}</b>` : ''} ${tag}</div>
                    </div>
                    <select class="comp-cat res-cat" title="ประเภท">${opts}</select>
                </div>
                ${it.cat === 'not' ? '' : `
                <div class="res-note">${esc(r.note || '')}</div>
                <div class="res-inputs">
                    <label>ชั้น <input type="number" class="res-floors" min="1" max="99" value="${m.floors || ''}" placeholder="${f && f.src === 'osm' ? f.v : '?'}"></label>
                    <label>ห้องจริง <input type="number" class="res-rooms-in" min="1" max="20000" value="${m.rooms || ''}" placeholder="${r.rooms && r.src !== 'manual' ? r.rooms : '?'}"></label>
                </div>`}
            </div>`;
        }).join('');
        el.querySelectorAll('.res-item').forEach(row => {
            const it = items.find(i => String(i.id) === row.dataset.id);
            if (!it) return;
            row.addEventListener('click', e => {
                if (e.target.closest('select,input,label')) return;
                map.setView(it.latlng, Math.max(map.getZoom(), 18));
                if (it._marker) it._marker.openPopup();
            });
            row.querySelector('.res-cat').addEventListener('change', e => {
                it.cat = e.target.value;
                setMem(it, { cat: it.cat === it.autoCat ? undefined : it.cat });
                if (it.cat !== 'not' && !it.osmChecked) enrichOSM([it]).then(() => render(false));
                render(false);
            });
            const fi = row.querySelector('.res-floors'), ri = row.querySelector('.res-rooms-in');
            if (fi) fi.addEventListener('change', () => { setMem(it, { floors: posInt(fi.value) }); render(false); });
            if (ri) ri.addEventListener('change', () => { setMem(it, { rooms: posInt(ri.value) }); render(false); });
        });
        $('res-actions').style.display = center ? 'flex' : 'none';
        $('res-toggles').style.display = items.length ? 'flex' : 'none';
    }
    const posInt = v => { const n = Math.round(Number(v)); return n > 0 ? n : undefined; };
    function setMem(it, patch) {
        const cur = Object.assign({}, mem[it.id] || {}, patch);
        Object.keys(cur).forEach(k => cur[k] === undefined && delete cur[k]);
        delete cur.name; delete cur.at;
        if (Object.keys(cur).length) mem[it.id] = Object.assign(cur, { name: it.name, at: new Date().toISOString() });
        else delete mem[it.id];
        storeMem();
    }

    function updateSearchBtn() {
        if (busy) return;
        $('btn-res-search').textContent = `🔍 ค้นหาที่พักรัศมี ${fmtR(readRadius() || radius)}`;
    }
    function onRadiusChange() {
        const r = readRadius();
        if (!r) return;
        $('res-radius').value = r;
        updateSearchBtn();
        if (!center || !searchedRadius) return;
        if (r <= searchedRadius) { radius = r; applyRadius(true); }
        else status(`รัศมี ${fmtR(r)} ใหญ่กว่าที่ค้นไว้ (${fmtR(searchedRadius)}) — กดค้นหาที่พักอีกครั้ง`);
    }

    // ---------- copy / clear / export ----------
    function copyList() {
        const act = items.filter(onMap);
        const total = act.reduce((s, i) => s + (roomsOf(i).rooms || 0), 0);
        const lines = [`หอพัก/อพาร์ตเมนต์/คอนโด ในรัศมี ${fmtR(radius)}: ${act.length} โครงการ · รวม ${fmtN(total)} ห้อง`];
        act.forEach(it => {
            const r = roomsOf(it);
            lines.push(`${it._num}. ${it.name} (${CAT_INFO[it.cat].label}) – ${fmtDist(it.dist)} – ${r.rooms ? roomsText(r) + (r.src === 'estimate' ? ' (ประเมิน)' : '') : 'ไม่ทราบจำนวนห้อง'}`);
        });
        if (center) lines.push(`จุดที่สนใจ: ${center.lat.toFixed(6)}, ${center.lng.toFixed(6)}`);
        const text = lines.join('\n');
        const done = () => status('📋 คัดลอกรายชื่อที่พัก + จำนวนห้องแล้ว');
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done).catch(() => window.prompt('คัดลอกข้อความนี้', text));
        else window.prompt('คัดลอกข้อความนี้', text);
    }
    function clearAll() {
        raw = []; items = []; center = null; searchedRadius = 0;
        if (layer) layer.clearLayers();
        $('res-list').innerHTML = '';
        $('res-summary').innerHTML = '';
        $('res-actions').style.display = 'none';
        $('res-toggles').style.display = 'none';
        status('ล้างข้อมูลที่พักแล้ว (ค่าชั้น/ห้องที่กรอกยังจำไว้)');
    }
    function exportData() {
        if (!center || !items.length) return null;
        const act = items.filter(onMap);
        return {
            radius_m: radius,
            center: { lat: +center.lat.toFixed(6), lon: +center.lng.toFixed(6) },
            total_rooms: act.reduce((s, i) => s + (roomsOf(i).rooms || 0), 0),
            items: act.map(i => {
                const r = roomsOf(i), f = floorsOf(i);
                return {
                    name: i.name, category: i.cat, distance_m: Math.round(i.dist),
                    lat: +i.latlng.lat.toFixed(6), lon: +i.latlng.lng.toFixed(6),
                    rooms: r.rooms, rooms_source: r.src, floors: f ? f.v : null,
                    footprint_m2: i.osm ? Math.round(i.osm.area) : null, place_id: i.id
                };
            })
        };
    }
    window.RC_RESIDENCES = { export: exportData };

    // ---------- wire UI ----------
    document.addEventListener('DOMContentLoaded', () => {
        if (!$('btn-res-search')) return;
        $('btn-res-search').addEventListener('click', runSearch);
        const inp = $('res-radius');
        inp.addEventListener('input', updateSearchBtn);
        inp.addEventListener('change', onRadiusChange);
        inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); onRadiusChange(); if (!center || readRadius() > searchedRadius) runSearch(); } });
        $('res-show-labels').addEventListener('change', e => { showLabels = e.target.checked; render(false); });
        $('res-show-not').addEventListener('change', e => { showNot = e.target.checked; render(false); });
        $('btn-res-copy').addEventListener('click', copyList);
        $('btn-res-clear').addEventListener('click', clearAll);
        updateSearchBtn();
    });
})();

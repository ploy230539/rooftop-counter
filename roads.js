// ===== Yellow roads — แผนที่เส้นถนนสีเหลือง ปรับขนาดเส้นได้ (Google Maps styling) =====
// Copyright (c) 2025-2026 Kanyarat Saosomphop. All rights reserved.
//
// เพิ่ม base layer 2 แบบในตัวเลือก layer: "Google ถนนเหลือง" และ "Google ภาพถ่าย+ถนนเหลือง"
// Google ไม่ redraw ขนาดเส้นใหม่ให้ layer ที่เปิดอยู่ → ตอนเลื่อนแถบขนาด จะสร้าง layer ใหม่แทนที่ข้างใน LayerGroup
(function () {
    const W_KEY = 'rc-road-width-v1';
    const MIN_W = 1, MAX_W = 12, DEF_W = 4;
    const COLOR = '#facc15', EDGE = '#a16207';

    let map = null, width = loadWidth(), control = null;
    const groups = [];   // { group, type }

    function loadWidth() {
        try { const v = +localStorage.getItem(W_KEY); return v >= MIN_W && v <= MAX_W ? v : DEF_W; } catch (e) { return DEF_W; }
    }
    function saveWidth() { try { localStorage.setItem(W_KEY, String(width)); } catch (e) { /* private mode */ } }

    // ถนนใหญ่หนากว่าซอย ตามสัดส่วนเดียวกัน
    function styles(w) {
        return [
            { featureType: 'road', elementType: 'geometry.fill', stylers: [{ color: COLOR }] },
            { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: EDGE }] },
            { featureType: 'road.highway', elementType: 'geometry', stylers: [{ weight: +(w * 1.6).toFixed(1) }] },
            { featureType: 'road.arterial', elementType: 'geometry', stylers: [{ weight: +(w * 1.3).toFixed(1) }] },
            { featureType: 'road.local', elementType: 'geometry', stylers: [{ weight: w }] }
        ];
    }
    const mutant = type => L.gridLayer.googleMutant({ type, maxZoom: 21, styles: styles(width) });

    function rebuild() {
        groups.forEach(g => {
            g.group.clearLayers();
            g.group.addLayer(mutant(g.type));
        });
    }
    let timer = null;
    function setWidth(w) {
        width = Math.min(MAX_W, Math.max(MIN_W, Math.round(w)));
        saveWidth();
        const v = document.getElementById('road-width-val');
        if (v) v.textContent = width + ' px';
        clearTimeout(timer);
        timer = setTimeout(() => { if (activeGroup()) rebuild(); else needRebuild = true; }, 300);
    }
    let needRebuild = false;
    const activeGroup = () => groups.find(g => map && map.hasLayer(g.group));

    // แถบปรับขนาดเส้น (มุมซ้ายล่าง) — โชว์เฉพาะตอนเลือก layer ถนนเหลือง
    const WidthControl = L.Control.extend({
        options: { position: 'bottomleft' },
        onAdd() {
            const div = L.DomUtil.create('div', 'road-width-ctl');
            div.innerHTML = `<span class="road-swatch"></span><b>ขนาดเส้นถนน</b>
                <input type="range" id="road-width" min="${MIN_W}" max="${MAX_W}" step="1" value="${width}">
                <span id="road-width-val">${width} px</span>`;
            L.DomEvent.disableClickPropagation(div);
            L.DomEvent.disableScrollPropagation(div);
            div.querySelector('input').addEventListener('input', e => setWidth(+e.target.value));
            return div;
        }
    });
    function syncControl() {
        const on = !!activeGroup();
        if (on && !control) control = new WidthControl().addTo(map);
        if (!on && control) { control.remove(); control = null; }
        if (on && needRebuild) { needRebuild = false; rebuild(); }
    }

    // เรียกจาก map-mode.js หลัง Google Maps โหลดเสร็จ
    function init(m, layerControl) {
        if (map || !L.gridLayer || !L.gridLayer.googleMutant) return;
        map = m;
        [['roadmap', '🟡 Google ถนนเหลือง'], ['hybrid', '🟡 Google ภาพถ่าย+ถนนเหลือง']].forEach(([type, name]) => {
            const group = L.layerGroup([mutant(type)]);
            groups.push({ group, type });
            layerControl.addBaseLayer(group, name);
        });
        map.on('baselayerchange', () => setTimeout(syncControl, 0));
    }

    window.RC_ROADS = { init, setWidth, getWidth: () => width };
})();

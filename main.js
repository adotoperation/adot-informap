// --- 주소 복사 함수 (글로벌 스코프) ---
window.copyAddress = function (text, btn) {
    if (!text) return;

    // 이벤트 전파 방지 (지도의 클릭 이벤트가 발생하지 않도록)
    if (window.event) window.event.stopPropagation();

    function showSuccess() {
        if (btn) {
            const originalHTML = btn.innerHTML;
            btn.innerHTML = '✅';
            btn.style.color = '#2ecc71';
            btn.style.borderColor = '#2ecc71';
            setTimeout(() => {
                btn.innerHTML = originalHTML;
                btn.style.color = '';
                btn.style.borderColor = '';
            }, 1000);
        }
    }

    // 1. 임시 textarea를 활용한 복사 (가장 확실한 방식)
    const textArea = document.createElement("textarea");
    textArea.value = text;
    textArea.style.position = "fixed";
    textArea.style.left = "-9999px";
    textArea.style.top = "0";
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();

    let successful = false;
    try {
        successful = document.execCommand('copy');
    } catch (err) {
        console.error('execCommand copy error:', err);
    }
    document.body.removeChild(textArea);

    if (successful) {
        showSuccess();
    } else if (navigator.clipboard && navigator.clipboard.writeText) {
        // 2. Clipboard API (폴백)
        navigator.clipboard.writeText(text).then(showSuccess).catch(err => {
            console.error('Clipboard API error:', err);
        });
    }
};

// 카카오 맵 SDK 로드 후 실행
kakao.maps.load(() => {
    const SPREADSHEET_ID = '15j_oGnuXNYTMNVFx16xfeeQiHB5MruPYkR1qmXRcyeg';
    const CSV_URL = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/export?format=csv&gid=0`;
    const BRANCH_CSV_URL = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent('지점위치')}`;
    const SCHOOL_CSV_URL = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent('학교정보')}`;

    // 아이콘 URL 설정
    const branchIconUrl = 'https://cdn-icons-png.flaticon.com/512/3534/3534033.png'; // 교육 배지
    const schoolIconUrl = 'https://cdn-icons-png.flaticon.com/512/167/167707.png'; // 학교 건물 아이콘 (더 명확한 디자인)

    // 레이어 우선순위 (z-index)
    const Z_INDEX = {
        INFO_POPUP: 3000, // 상세 정보 팝업
        BRANCH: 2000,     // 지점 마커/라벨 (3순위)
        SCHOOL: 2500,     // 학교 마커/배지 (1순위)
        RADIUS: 4000,     // 반경 합계 라벨 (최상위)
        ACADEMY: 2200     // 학원 밀집도 (2순위)
    };

    // 데이터 저장용 변수
    let searchData = [];
    let circles = [];
    let clickMarker = null;
    let radiusLabel = null;
    let schoolOverlays = [];
    let allSchoolData = [];
    let academyOverlays = [];
    let allAcademyData = [];
    let allAcademyMarkers = []; // 학원 마커 전체 저장용 추가
    let lastClickPos = null;

    // --- 주소 검색용 객체 생성 ---
    const geocoder = new kakao.maps.services.Geocoder();

    const container = document.getElementById('map');
    const options = {
        center: new kakao.maps.LatLng(37.5665, 126.9780),
        level: 8
    };
    const map = new kakao.maps.Map(container, options);

    // --- 학원용 클러스터러 ---
    const clusterer = new kakao.maps.MarkerClusterer({
        map: map,
        averageCenter: true,
        minLevel: 5,
        styles: [
            { width: '40px', height: '40px', background: 'rgba(46, 204, 113, 0.9)', borderRadius: '50%', color: '#fff', textAlign: 'center', fontWeight: 'bold', lineHeight: '40px', border: '2px solid #fff', zIndex: Z_INDEX.ACADEMY },
            { width: '50px', height: '50px', background: 'rgba(52, 152, 219, 0.9)', borderRadius: '50%', color: '#fff', textAlign: 'center', fontWeight: 'bold', lineHeight: '50px', border: '2px solid #fff', zIndex: Z_INDEX.ACADEMY },
            { width: '60px', height: '60px', background: 'rgba(241, 196, 15, 0.9)', borderRadius: '50%', color: '#fff', textAlign: 'center', fontWeight: 'bold', lineHeight: '60px', border: '2px solid #fff', zIndex: Z_INDEX.ACADEMY },
            { width: '70px', height: '70px', background: 'rgba(230, 126, 34, 0.9)', borderRadius: '50%', color: '#fff', textAlign: 'center', fontWeight: 'bold', lineHeight: '70px', border: '2px solid #fff', zIndex: Z_INDEX.ACADEMY },
            { width: '80px', height: '80px', background: 'rgba(231, 76, 60, 0.9)', borderRadius: '50%', color: '#fff', textAlign: 'center', fontWeight: 'bold', lineHeight: '80px', border: '2px solid #fff', zIndex: Z_INDEX.ACADEMY }
        ]
    });

    function getAcademyColor(total) {
        if (total === 0) return '#ffffff';
        if (total <= 25) return '#2ecc71';      // LV1: Green
        if (total <= 50) return '#3498db';      // LV2: Blue
        if (total <= 75) return '#f1c40f';      // LV3: Yellow
        if (total <= 100) return '#e67e22';     // LV4: Orange
        return '#e74c3c';                       // LV5: Red
    }

    function getAcademyClusterStyle(total) {
        let backgroundColor, size;
        if (total <= 25) { backgroundColor = 'rgba(46, 204, 113, 0.9)'; size = 40; }
        else if (total <= 50) { backgroundColor = 'rgba(52, 152, 219, 0.9)'; size = 50; }
        else if (total <= 75) { backgroundColor = 'rgba(241, 196, 15, 0.9)'; size = 60; }
        else if (total <= 100) { backgroundColor = 'rgba(230, 126, 34, 0.9)'; size = 70; }
        else { backgroundColor = 'rgba(231, 76, 60, 0.9)'; size = 80; }

        return `width: ${size}px; height: ${size}px; background: ${backgroundColor}; border-radius: 50%; color: #fff; text-align: center; font-weight: bold; line-height: ${size}px; border: 2px solid #fff; z-index: ${Z_INDEX.ACADEMY};`;
    }

    kakao.maps.event.addListener(clusterer, 'clustered', function (clusters) {
        clusters.forEach(cluster => {
            const markers = cluster.getMarkers();
            const totalAcademies = markers.reduce((sum, marker) => sum + (marker.academyCount || 0), 0);
            const clusterMarker = cluster.getClusterMarker();
            clusterMarker.setContent(`<div style="${getAcademyClusterStyle(totalAcademies)}">${totalAcademies.toLocaleString()}</div>`);
            clusterMarker.setZIndex(Z_INDEX.ACADEMY);
        });
    });

    // --- 학교용 클러스터러 (학생 수 합산) ---
    const schoolClusterer = new kakao.maps.MarkerClusterer({
        map: map,
        averageCenter: true,
        minLevel: 5,
        styles: []
    });

    function getSchoolClusterStyle(total) {
        let backgroundColor, size;
        if (total < 1000) { backgroundColor = 'rgba(103, 58, 201, 0.7)'; size = 45; }
        else if (total < 3000) { backgroundColor = 'rgba(84, 45, 178, 0.8)'; size = 55; }
        else if (total < 7000) { backgroundColor = 'rgba(67, 34, 150, 0.9)'; size = 65; }
        else if (total < 15000) { backgroundColor = 'rgba(54, 25, 128, 0.95)'; size = 75; }
        else { backgroundColor = 'rgba(43, 15, 107, 1)'; size = 85; }

        return `width: ${size}px; height: ${size}px; background: ${backgroundColor}; border-radius: 50%; color: #fff; text-align: center; font-weight: 900; line-height: ${size}px; border: 2px solid #a29bfe; font-size: ${size / 4}px; box-shadow: 0 4px 15px rgba(0,0,0,0.6); backdrop-filter: blur(5px); z-index: ${Z_INDEX.SCHOOL};`;
    }

    kakao.maps.event.addListener(schoolClusterer, 'clustered', function (clusters) {
        clusters.forEach(cluster => {
            const markers = cluster.getMarkers();
            const totalStudents = markers.reduce((sum, marker) => sum + (marker.studentCount || 0), 0);
            const clusterMarker = cluster.getClusterMarker();
            clusterMarker.setContent(`<div style="${getSchoolClusterStyle(totalStudents)}">${totalStudents.toLocaleString()}</div>`);
            clusterMarker.setZIndex(Z_INDEX.SCHOOL);
        });
    });


    function getDistance(p1, p2) {
        const poly = new kakao.maps.Polyline({ path: [p1, p2] });
        return poly.getLength();
    }

    function drawRadius(position) {
        // 이미 반경이 표시 중이라면 제거 (토글 기능)
        if (clickMarker && clickMarker.getMap()) {
            clickMarker.setMap(null);
            clickMarker = null;
            if (radiusLabel) radiusLabel.setMap(null);
            circles.forEach(circle => circle.setMap(null));
            circles = [];
            lastClickPos = null;
            return;
        }

        lastClickPos = position;
        if (clickMarker) clickMarker.setMap(null);
        if (radiusLabel) radiusLabel.setMap(null);
        circles.forEach(circle => circle.setMap(null));
        circles = [];

        clickMarker = new kakao.maps.Marker({ position: position, map: map, zIndex: Z_INDEX.RADIUS - 10 });

        const radii = [{ r: 1000, color: '#FF0000' }, { r: 3000, color: '#2ecc71' }, { r: 5000, color: '#3498db' }];
        radii.forEach(item => {
            const circle = new kakao.maps.Circle({
                center: position, radius: item.r, strokeWeight: 2, strokeColor: item.color, strokeOpacity: 0.7, strokeStyle: 'dashed', fillColor: item.color, fillOpacity: 0.1, zIndex: 0
            });
            circle.setMap(map);
            circles.push(circle);
        });

        calculateRadiusSum();
        map.panTo(position);
    }

    function calculateRadiusSum() {
        if (!lastClickPos || !radiusLabel) return;
        const selectedTypes = Array.from(document.querySelectorAll('.school-filter:checked')).map(cb => cb.value);

        // 상세 집계 데이터
        let sum1km = 0;
        let sum3km = 0;
        let sum5km = 0;
        let academy1km = 0;

        allSchoolData.forEach(school => {
            if (!selectedTypes.includes(school.type)) return;
            const dist = getDistance(lastClickPos, school.pos);
            if (dist <= 1000) sum1km += school.count;
            if (dist <= 3000) sum3km += school.count;
            if (dist <= 5000) sum5km += school.count;
        });

        allAcademyData.forEach(academy => {
            const dist = getDistance(lastClickPos, academy.pos);
            if (dist <= 1000) academy1km += academy.count;
        });

        // 주소 검색 (좌표 -> 주소)
        geocoder.coord2Address(lastClickPos.getLng(), lastClickPos.getLat(), (result, status) => {
            let addr = status === kakao.maps.services.Status.OK ?
                (result[0].road_address ? result[0].road_address.address_name : result[0].address.address_name)
                : "주소 정보 없음";

            const academyColor = getAcademyColor(academy1km);
            const addrEscaped = addr.replace(/'/g, "\\'");
            const labelContent = `
                <div class="radius-summary-label" onclick="if(window.event) window.event.stopPropagation();" onmousedown="if(window.event) window.event.stopPropagation();">
                    <div class="rs-header">
                        <span class="rs-title">${addr}</span>
                        <button class="copy-btn" title="주소 복사" onclick="copyAddress('${addrEscaped}', this)">
                            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
                        </button>
                    </div>
                    <div class="rs-grid">
                        <div class="rs-item"><label>반경 1km 학생수</label><value>${sum1km.toLocaleString()}명</value></div>
                        <div class="rs-item"><label>반경 3km 학생수</label><value>${sum3km.toLocaleString()}명</value></div>
                        <div class="rs-item"><label>반경 5km 학생수</label><value>${sum5km.toLocaleString()}명</value></div>
                        <div class="rs-item"><label>반경 1km 학원수</label><value style="color:${academyColor};">${academy1km.toLocaleString()}개</value></div>
                    </div>
                </div>`;

            radiusLabel.setContent(labelContent);
            if (radiusLabel.getMap() === null) radiusLabel.setMap(map);
            radiusLabel.setPosition(lastClickPos);
            radiusLabel.setZIndex(Z_INDEX.RADIUS);
        });
    }

    function applySchoolFilter() {
        // '전체' 체크박스 상태 업데이트
        const filters = Array.from(document.querySelectorAll('.school-filter'));
        const checkedFilters = filters.filter(cb => cb.checked);
        const filterAll = document.getElementById('filter-all');

        if (checkedFilters.length === filters.length) {
            filterAll.checked = true;
        } else {
            filterAll.checked = false;
        }

        const selectedTypes = checkedFilters.map(cb => cb.value);
        const filteredMarkers = [];
        allSchoolData.forEach(school => {
            if (selectedTypes.includes(school.type)) filteredMarkers.push(school.marker);
        });

        schoolClusterer.clear();
        schoolClusterer.addMarkers(filteredMarkers);
        updateVisibility();
        calculateRadiusSum();
    }

    // --- 전체 선택/해제 핸들러 ---
    function toggleAllFilters(e) {
        const isChecked = e.target.checked;
        document.querySelectorAll('.school-filter').forEach(cb => {
            cb.checked = isChecked;
        });
        applySchoolFilter();
    }

    // --- 데이터 로드: 학원 밀집도 ---
    fetch(CSV_URL)
        .then(response => response.text())
        .then(data => {
            const rows = data.split('\n').slice(1);
            const markers = [];
            rows.forEach(row => {
                if (!row.trim()) return;
                const columns = row.split(/,(?=(?:(?:[^"]*"){2})*[^"]*$)/);
                const name = (columns[0] || "").replace(/"/g, '').trim();
                const count = parseInt(columns[1]?.replace(/"/g, '').trim()) || 0;
                const lat = parseFloat(columns[2]?.replace(/"/g, '').trim());
                const lng = parseFloat(columns[3]?.replace(/"/g, '').trim());
                if (!isNaN(lat) && !isNaN(lng)) {
                    const pos = new kakao.maps.LatLng(lat, lng);

                    const dotIcon = new kakao.maps.MarkerImage(
                        'https://t1.daumcdn.net/localimg/localimages/07/mapapidoc/markerStar.png',
                        new kakao.maps.Size(1, 1),
                        { offset: new kakao.maps.Point(0, 0) }
                    );

                    const marker = new kakao.maps.Marker({
                        position: pos,
                        image: dotIcon,
                        zIndex: Z_INDEX.ACADEMY
                    });
                    marker.academyCount = count;
                    kakao.maps.event.addListener(marker, 'click', () => drawRadius(pos));
                    markers.push(marker);

                    const labelContent = document.createElement('div');
                    labelContent.className = 'academy-badge zoom-fade';
                    labelContent.innerHTML = `<div class="badge-text"><span class="badge-count">${count.toLocaleString()}</span></div>`;
                    labelContent.onclick = () => drawRadius(pos);

                    const labelOverlay = new kakao.maps.CustomOverlay({
                        position: pos,
                        content: labelContent,
                        yAnchor: 0.5,
                        zIndex: Z_INDEX.ACADEMY + 1
                    });

                    allAcademyMarkers.push(marker); // 마커 배열에 추가
                    allAcademyData.push({ pos, count, marker, overlay: labelOverlay });
                }
            });
            // 초기 상태에 따라 클러스터러 동작 결정
            if (document.getElementById('filter-academy').checked) {
                clusterer.addMarkers(allAcademyMarkers);
            }
            updateVisibility();
        });

    // --- 데이터 로드: 지점 위치 ---
    fetch(BRANCH_CSV_URL)
        .then(response => response.text())
        .then(data => {
            const rows = data.split('\n').slice(1);
            rows.forEach(row => {
                if (!row.trim()) return;
                const columns = row.split(/,(?=(?:(?:[^"]*"){2})*[^"]*$)/);
                const name = columns[0] ? columns[0].replace(/"/g, '').trim() : '지점';
                const lat = parseFloat(columns[2]?.replace(/"/g, '').trim());
                const lng = parseFloat(columns[3]?.replace(/"/g, '').trim());
                if (!isNaN(lat) && !isNaN(lng)) {
                    const pos = new kakao.maps.LatLng(lat, lng);
                    searchData.push({ name: `[지점] ${name}`, pos });
                    const markerIcon = new kakao.maps.MarkerImage(branchIconUrl, new kakao.maps.Size(42, 42));
                    const marker = new kakao.maps.Marker({ position: pos, image: markerIcon, title: name, map: map, zIndex: Z_INDEX.BRANCH });
                    kakao.maps.event.addListener(marker, 'click', () => drawRadius(pos));
                    new kakao.maps.CustomOverlay({ position: pos, content: `<div class="branch-label">${name}</div>`, yAnchor: 2.3, map: map, zIndex: Z_INDEX.BRANCH });
                }
            });
        });

    // --- 데이터 로드: 학교 정보 ---
    fetch(SCHOOL_CSV_URL)
        .then(response => response.text())
        .then(data => {
            const rows = data.split('\n').slice(1);
            const schoolMarkers = [];
            rows.forEach(row => {
                if (!row.trim()) return;
                const columns = row.split(/,(?=(?:(?:[^"]*"){2})*[^"]*$)/);
                if (columns.length < 10) return;

                const rawLevel = columns[9] ? columns[9].replace(/"/g, '').trim() : "";
                const rawDetail = columns[2] ? columns[2].replace(/"/g, '').trim() : "";

                let type = "기타";
                if (rawLevel.includes("중학교")) { type = "중학교"; }
                else if (rawLevel.includes("고등학교")) { type = rawDetail || "일반고등학교"; }

                const name = (columns[1] || "학교").replace(/"/g, '').trim();
                const lat = parseFloat(columns[3]?.replace(/"/g, '').trim());
                const lng = parseFloat(columns[4]?.replace(/"/g, '').trim());
                const g1 = (columns[5] || "0").replace(/"/g, '').trim();
                const g2 = (columns[6] || "0").replace(/"/g, '').trim();
                const g3 = (columns[7] || "0").replace(/"/g, '').trim();
                const totalText = (columns[8] || "0").replace(/"/g, '').trim();
                const total = parseInt(totalText.replace(/,/g, '')) || 0;

                if (!isNaN(lat) && !isNaN(lng)) {
                    const pos = new kakao.maps.LatLng(lat, lng);
                    searchData.push({ name: `[${type}] ${name}`, pos });
                    const markerIcon = new kakao.maps.MarkerImage(schoolIconUrl, new kakao.maps.Size(32, 32));
                    const marker = new kakao.maps.Marker({ position: pos, image: markerIcon, title: name, zIndex: Z_INDEX.SCHOOL });
                    marker.studentCount = total;

                    kakao.maps.event.addListener(marker, 'click', () => {
                        drawRadius(pos);
                        const overlayId = `school-overlay-${Math.random().toString(36).substr(2, 9)}`;
                        const overlayContent = `
                            <div class="school-overlay" id="${overlayId}">
                                <div style="position:absolute; right:10px; top:10px; cursor:pointer; color:rgba(255,255,255,0.5);" onclick="document.getElementById('${overlayId}').parentElement.style.display='none'">✕</div>
                                <strong>${name}</strong>
                                <div class="student-stats-row horizontal">
                                    <div class="stat-item"><span>1학년</span><p>${g1}</p></div>
                                    <div class="stat-item border"><span>2학년</span><p>${g2}</p></div>
                                    <div class="stat-item border"><span>3학년</span><p>${g3}</p></div>
                                    <div class="stat-item total border"><span>총원</span><p>${total.toLocaleString()}</p></div>
                                </div>
                            </div>`;
                        const overlay = new kakao.maps.CustomOverlay({ content: overlayContent, map: map, position: pos, yAnchor: 1.6, zIndex: Z_INDEX.INFO_POPUP });
                        // 자동 삭제 대신 사용자가 닫도록 함 (또는 10초 후 자동 삭제)
                        setTimeout(() => overlay.setMap(null), 15000);
                    });

                    const labelContent = `<div class="school-badge zoom-fade"><img src="${schoolIconUrl}" width="16" height="16"><div class="badge-text"><span class="badge-name">${name}</span><div class="badge-grades"><span>1학년:${g1}</span><span>2학년:${g2}</span><span>3학년:${g3}</span><span class="total">계:${total.toLocaleString()}</span></div></div></div>`;
                    const labelOverlay = new kakao.maps.CustomOverlay({ position: pos, content: labelContent, yAnchor: 2.2, zIndex: Z_INDEX.SCHOOL });

                    allSchoolData.push({
                        pos,
                        count: total,
                        g1: parseInt(g1.replace(/,/g, '')) || 0,
                        g2: parseInt(g2.replace(/,/g, '')) || 0,
                        g3: parseInt(g3.replace(/,/g, '')) || 0,
                        type,
                        name,
                        marker,
                        overlay: labelOverlay
                    });
                    schoolMarkers.push(marker);
                }
            });
            schoolClusterer.addMarkers(schoolMarkers);
            radiusLabel = new kakao.maps.CustomOverlay({ yAnchor: 1.2, zIndex: Z_INDEX.RADIUS });

            // 필터 이벤트 등록
            document.getElementById('filter-all').addEventListener('change', toggleAllFilters);
            document.querySelectorAll('.school-filter').forEach(cb => {
                cb.addEventListener('change', applySchoolFilter);
            });
            document.getElementById('filter-academy').addEventListener('change', updateVisibility);

            updateVisibility();
        });

    function updateVisibility() {
        const level = map.getLevel();
        const visible = level <= 4;
        const selectedTypes = Array.from(document.querySelectorAll('.school-filter:checked')).map(cb => cb.value);
        const academyVisible = document.getElementById('filter-academy').checked;

        allSchoolData.forEach(school => {
            const shouldBeVisible = visible && selectedTypes.includes(school.type);
            school.overlay.setMap(shouldBeVisible ? map : null);
        });

        allAcademyData.forEach(academy => {
            // academyVisible이 체크되어 있을 때만 마커의 오버레이(배지)를 지도에 표시
            academy.overlay.setMap(visible && academyVisible ? map : null);
        });

        // 학원 클러스터러(숫자 뭉치) 표시 제어
        if (academyVisible) {
            if (clusterer.getMarkers().length === 0) {
                clusterer.addMarkers(allAcademyMarkers);
            }
        } else {
            clusterer.clear();
        }
    }

    kakao.maps.event.addListener(map, 'zoom_changed', updateVisibility);
    const searchInput = document.getElementById('branch-search');
    const searchResults = document.getElementById('search-results');
    searchInput.addEventListener('input', (e) => {
        const keyword = e.target.value.trim().toLowerCase();
        if (!keyword) { searchResults.style.display = 'none'; return; }
        const filtered = searchData.filter(item => item.name.toLowerCase().includes(keyword));
        if (filtered.length > 0) {
            searchResults.innerHTML = filtered.map(item => `<div class="search-item" data-lat="${item.pos.getLat()}" data-lng="${item.pos.getLng()}">${item.name}</div>`).join('');
            searchResults.style.display = 'block';
        } else { searchResults.innerHTML = '<div class="search-item">결과 없음</div>'; searchResults.style.display = 'block'; }
    });
    searchResults.addEventListener('click', (e) => {
        const item = e.target.closest('.search-item');
        if (item && item.dataset.lat) {
            const pos = new kakao.maps.LatLng(parseFloat(item.dataset.lat), parseFloat(item.dataset.lng));
            drawRadius(pos);
            searchInput.value = item.textContent;
            searchResults.style.display = 'none';
        }
    });

    document.addEventListener('click', (e) => { if (!e.target.closest('#search-box')) searchResults.style.display = 'none'; });
    kakao.maps.event.addListener(map, 'click', (mouseEvent) => drawRadius(mouseEvent.latLng));

    // --- 키보드 내비게이션 추가 ---
    window.addEventListener('keydown', (e) => {
        // 검색창 입력 중에는 작동하지 않도록 함
        if (document.activeElement.tagName === 'INPUT') return;

        const moveAmount = 0.005 * Math.pow(1.5, map.getLevel() - 4); // 줌 레벨에 따른 이동 거리 보정
        const center = map.getCenter();
        let lat = center.getLat();
        let lng = center.getLng();

        switch (e.key) {
            case 'ArrowUp': lat += moveAmount; break;
            case 'ArrowDown': lat -= moveAmount; break;
            case 'ArrowLeft': lng -= moveAmount; break;
            case 'ArrowRight': lng += moveAmount; break;
            case '+':
            case '=': map.setLevel(map.getLevel() - 1, { animate: true }); return;
            case '-':
            case '_': map.setLevel(map.getLevel() + 1, { animate: true }); return;
            default: return;
        }

        e.preventDefault(); // 방향키 기본 스크롤 방지
        map.setCenter(new kakao.maps.LatLng(lat, lng));
    });
});

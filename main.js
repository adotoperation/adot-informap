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
        BRANCH: 2500,     // 지점 마커/라벨
        SCHOOL: 2000,     // 학교 마커/배지
        RADIUS: 1000,     // 반경 합계 라벨
        ACADEMY: 100      // 학원 밀집도
    };

    // 데이터 저장용 변수
    let searchData = [];
    let circles = [];
    let clickMarker = null;
    let radiusLabel = null;
    let schoolOverlays = [];
    let allSchoolData = [];
    let lastClickPos = null;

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
        calculator: [26, 51, 76, 101],
        styles: [
            { width: '40px', height: '40px', background: 'rgba(46, 204, 113, 0.9)', borderRadius: '50%', color: '#fff', textAlign: 'center', fontWeight: 'bold', lineHeight: '40px', border: '2px solid #fff', zIndex: Z_INDEX.ACADEMY },
            { width: '50px', height: '50px', background: 'rgba(52, 152, 219, 0.9)', borderRadius: '50%', color: '#fff', textAlign: 'center', fontWeight: 'bold', lineHeight: '50px', border: '2px solid #fff', zIndex: Z_INDEX.ACADEMY },
            { width: '60px', height: '60px', background: 'rgba(241, 196, 15, 0.9)', borderRadius: '50%', color: '#fff', textAlign: 'center', fontWeight: 'bold', lineHeight: '60px', border: '2px solid #fff', zIndex: Z_INDEX.ACADEMY },
            { width: '70px', height: '70px', background: 'rgba(230, 126, 34, 0.9)', borderRadius: '50%', color: '#fff', textAlign: 'center', fontWeight: 'bold', lineHeight: '70px', border: '2px solid #fff', zIndex: Z_INDEX.ACADEMY },
            { width: '80px', height: '80px', background: 'rgba(231, 76, 60, 0.9)', borderRadius: '50%', color: '#fff', textAlign: 'center', fontWeight: 'bold', lineHeight: '80px', border: '2px solid #fff', zIndex: Z_INDEX.ACADEMY }
        ]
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
        const sum3km = allSchoolData.reduce((sum, school) => {
            if (!selectedTypes.includes(school.type)) return sum;
            const dist = getDistance(lastClickPos, school.pos);
            return dist <= 3000 ? sum + school.count : sum;
        }, 0);

        const labelContent = `<div class="radius-summary-label"><span class="rs-title">반경 3km 학생 수 합계</span><span class="rs-count">${sum3km.toLocaleString()}명</span></div>`;
        radiusLabel.setContent(labelContent);
        if (radiusLabel.getMap() === null) radiusLabel.setMap(map);
        radiusLabel.setPosition(lastClickPos);
        radiusLabel.setZIndex(Z_INDEX.RADIUS);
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
                const lat = parseFloat(columns[1]?.replace(/"/g, '').trim());
                const lng = parseFloat(columns[2]?.replace(/"/g, '').trim());
                if (!isNaN(lat) && !isNaN(lng)) {
                    const marker = new kakao.maps.Marker({ position: new kakao.maps.LatLng(lat, lng), zIndex: Z_INDEX.ACADEMY });
                    kakao.maps.event.addListener(marker, 'click', () => drawRadius(marker.getPosition()));
                    markers.push(marker);
                }
            });
            clusterer.addMarkers(markers);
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
                        const overlayContent = `<div class="school-overlay"><strong>${name}</strong><div class="student-stats-row horizontal"><div class="stat-item"><span>1학년</span><p>${g1}</p></div><div class="stat-item border"><span>2학년</span><p>${g2}</p></div><div class="stat-item border"><span>3학년</span><p>${g3}</p></div><div class="stat-item total border"><span>총원</span><p>${total.toLocaleString()}</p></div></div></div>`;
                        const overlay = new kakao.maps.CustomOverlay({ content: overlayContent, map: map, position: pos, yAnchor: 1.6, zIndex: Z_INDEX.INFO_POPUP });
                        setTimeout(() => overlay.setMap(null), 5000);
                    });

                    const labelContent = `<div class="school-badge zoom-fade"><img src="${schoolIconUrl}" width="16" height="16"><div class="badge-text"><span class="badge-name">${name}</span><span class="badge-count">${total.toLocaleString()}명</span></div></div>`;
                    const labelOverlay = new kakao.maps.CustomOverlay({ position: pos, content: labelContent, yAnchor: 2.2, zIndex: Z_INDEX.SCHOOL });

                    allSchoolData.push({ pos, count: total, type, name, marker, overlay: labelOverlay });
                    schoolMarkers.push(marker);
                }
            });
            schoolClusterer.addMarkers(schoolMarkers);
            radiusLabel = new kakao.maps.CustomOverlay({ yAnchor: 3.1, zIndex: Z_INDEX.RADIUS });

            // 필터 이벤트 등록
            document.getElementById('filter-all').addEventListener('change', toggleAllFilters);
            document.querySelectorAll('.school-filter').forEach(cb => {
                cb.addEventListener('change', applySchoolFilter);
            });

            updateVisibility();
        });

    function updateVisibility() {
        const level = map.getLevel();
        const visible = level <= 4;
        const selectedTypes = Array.from(document.querySelectorAll('.school-filter:checked')).map(cb => cb.value);
        allSchoolData.forEach(school => {
            const shouldBeVisible = visible && selectedTypes.includes(school.type);
            school.overlay.setMap(shouldBeVisible ? map : null);
        });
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

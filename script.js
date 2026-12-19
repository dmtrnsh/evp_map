
const svgNS = 'http://www.w3.org/2000/svg';

const EARTH_CIRCUMFERENCE = 2 * Math.PI * 6378137;
const ANIMATION_DURATION = 1600;
const COMPOSITION_WIDTH = 3000;
const BUILDING_GAP = 12;

const COLORS = {
    building: '#cbb58e',
    buildingHover: '#e5d3ae',
    stroke: '#ffffff'
};

// Карта

const map = new maplibregl.Map({
    container: 'map',
    style: 'https://tiles.openfreemap.org/styles/positron',
    center: [33.36, 45.19],
    zoom: 12
});

map.addControl(
    new maplibregl.NavigationControl(),
    'top-right'
);

// Геометрия

function getBuildingCenter(feature) {
    return turf.centroid(feature).geometry.coordinates;
}

function getBuildingAngle(feature) {
    const projected = turf.toMercator(feature);
    const polygons = turf.flatten(projected).features;

    let longestLength = 0;
    let longestAngle = 0;

    polygons.forEach(polygon => {
        const ring = polygon.geometry.coordinates[0];

        for (let i = 0; i < ring.length - 1; i++) {
            const start = ring[i];
            const end = ring[i + 1];

            const dx = end[0] - start[0];
            const dy = end[1] - start[1];

            const length = Math.hypot(dx, dy);

            if (length > longestLength) {
                longestLength = length;
                longestAngle = Math.atan2(dy, dx) * 180 / Math.PI;
            }
        }
    });

    return longestAngle;
}

function getMapScale() {
    return 512 * Math.pow(2, map.getZoom()) /
        EARTH_CIRCUMFERENCE;
}

function matrixToString(matrix) {
    return `matrix(${matrix.join(' ')})`;
}

function interpolateMatrix(from, to, progress) {
    return from.map((value, index) =>
        value + (to[index] - value) * progress
    );
}

function easeInOut(t) {
    return t < 0.5
        ? 4 * t * t * t
        : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

// Основная логика

map.on('load', async () => {

    try {

        const [buildingsResponse, districtsResponse] =
            await Promise.all([
                fetch('evp_building_4326.geojson'),
                fetch('rayon_evp_4326.geojson')
            ]);

        if (!buildingsResponse.ok || !districtsResponse.ok) {
            throw new Error('Не удалось загрузить GeoJSON');
        }

        const buildings = await buildingsResponse.json();
        const districts = await districtsResponse.json();

        console.log('Зданий:', buildings.features.length);

        // Подготовка зданий

        buildings.features.forEach((building, index) => {

            building.properties._id = index;

            building.properties.map_center =
                getBuildingCenter(building);

            const point = turf.pointOnFeature(building);

            let districtName = 'Не определён';

            for (const district of districts.features) {

                if (turf.booleanPointInPolygon(point, district)) {
                    districtName = district.properties.name;
                    break;
                }
            }

            building.properties.district = districtName;
        });

        // Источник карты

        map.addSource('buildings', {
            type: 'geojson',
            data: buildings,
            promoteId: '_id'
        });

        // Заливка зданий без чёрной обводки

        map.addLayer({
            id: 'buildings-fill',
            type: 'fill',
            source: 'buildings',
            paint: {
                'fill-color': [
                    'case',
                    ['boolean', ['feature-state', 'hover'], false],
                    COLORS.buildingHover,
                    COLORS.building
                ],
                'fill-opacity': 0.88
            }
        });

        // Элементы интерфейса

        const districtSelect =
            document.getElementById('district-select');

        const alignCheckbox =
            document.getElementById('align-buildings');

        const objectCount =
            document.getElementById('object-count');

        const currentMode =
            document.getElementById('current-mode');

        const mapArea =
            document.getElementById('visualization');

        const mapView =
            document.getElementById('map');

        const animationLayer =
            document.getElementById('animation-layer');

        const sharesView =
            document.getElementById('shares-view');

        const modeButtons =
            document.querySelectorAll('[data-mode]');

        let currentModeName = 'map';
        let isAnimating = false;
        let animatedGroups = [];
        let hoveredMapId = null;

        // Подсказка при наведении

        const tooltip = document.createElement('div');

        tooltip.className = 'building-tooltip';

        tooltip.innerHTML = `
            <div class="tooltip-id"></div>
            <div class="tooltip-area"></div>
        `;

        Object.assign(tooltip.style, {
            position: 'absolute',
            display: 'none',
            zIndex: '20',
            pointerEvents: 'none',
            padding: '10px 13px',
            background: 'rgba(24, 28, 33, 0.96)',
            border: '1px solid #626b76',
            borderRadius: '5px',
            color: '#eeeeee',
            fontSize: '12px',
            lineHeight: '1.6',
            whiteSpace: 'nowrap',
            boxShadow: '0 5px 18px rgba(0,0,0,0.3)'
        });

        mapArea.appendChild(tooltip);

        function getBuildingInfo(properties) {

            const id =
                properties.id ??
                properties.osm_id ??
                properties._id ??
                '—';

            const area = Number(properties.area_real);

            return {
                id,
                area: Number.isFinite(area)
                    ? area.toLocaleString('ru-RU', {
                        maximumFractionDigits: 1
                    }) + ' м²'
                    : '—'
            };
        }

        function showTooltip(properties, clientX, clientY) {

            const info = getBuildingInfo(properties);

            tooltip.querySelector('.tooltip-id').textContent =
                `ID: ${info.id}`;

            tooltip.querySelector('.tooltip-area').textContent =
                `Area: ${info.area}`;

            const rect = mapArea.getBoundingClientRect();

            const x = clientX - rect.left + 14;
            const y = clientY - rect.top + 14;

            tooltip.style.display = 'block';

            const maxX = mapArea.clientWidth -
                tooltip.offsetWidth - 10;

            const maxY = mapArea.clientHeight -
                tooltip.offsetHeight - 10;

            tooltip.style.left =
                `${Math.max(10, Math.min(x, maxX))}px`;

            tooltip.style.top =
                `${Math.max(10, Math.min(y, maxY))}px`;
        }

        function hideTooltip() {
            tooltip.style.display = 'none';
        }

        // Заполнение списка районов

        districts.features
            .map(feature => feature.properties.name)
            .sort((a, b) => a.localeCompare(b, 'ru'))
            .forEach(name => {

                const option = document.createElement('option');

                option.value = name;
                option.textContent = name;

                districtSelect.appendChild(option);
            });

        function getSelectedBuildings() {

            const selected = districtSelect.value;

            return selected === 'all'
                ? buildings.features
                : buildings.features.filter(
                    building =>
                        building.properties.district === selected
                );
        }

        function updateCount() {

            objectCount.textContent =
                getSelectedBuildings().length.toLocaleString('ru-RU')
                + ' зданий';
        }

        updateCount();

        // Наведение на здания в режиме Map

        map.on('mousemove', 'buildings-fill', event => {

            if (currentModeName !== 'map') return;

            const feature = event.features?.[0];

            if (!feature) return;

            const id = feature.id;

            if (hoveredMapId !== id) {

                if (hoveredMapId !== null) {
                    map.setFeatureState(
                        {
                            source: 'buildings',
                            id: hoveredMapId
                        },
                        { hover: false }
                    );
                }

                hoveredMapId = id;

                map.setFeatureState(
                    {
                        source: 'buildings',
                        id: hoveredMapId
                    },
                    { hover: true }
                );
            }

            map.getCanvas().style.cursor = 'pointer';

            showTooltip(
                feature.properties,
                event.originalEvent.clientX,
                event.originalEvent.clientY
            );
        });

        map.on('mouseleave', 'buildings-fill', () => {

            if (hoveredMapId !== null) {

                map.setFeatureState(
                    {
                        source: 'buildings',
                        id: hoveredMapId
                    },
                    { hover: false }
                );

                hoveredMapId = null;
            }

            map.getCanvas().style.cursor = '';

            hideTooltip();
        });

        // Матрица географического положения

        function getMapMatrix(building) {

            const point = map.project(
                building.properties.map_center
            );

            const scale = getMapScale();

            return [
                scale,
                0,
                0,
                -scale,
                point.x,
                point.y
            ];
        }

        // Локальная геометрия здания

        function createBuildingGeometry(building, alignBuildings) {

            const projected = turf.toMercator(building);

            const polygons = turf.flatten(projected).features;

            const center = turf.toMercator(
                turf.point(building.properties.map_center)
            ).geometry.coordinates;

            const paths = [];
            const allPoints = [];

            polygons.forEach(polygon => {

                let d = '';

                polygon.geometry.coordinates.forEach(ring => {

                    ring.forEach((point, index) => {

                        const x = point[0] - center[0];
                        const y = point[1] - center[1];

                        allPoints.push([x, y]);

                        d += `${index === 0 ? 'M' : 'L'} ${x} ${y} `;
                    });

                    d += 'Z ';
                });

                paths.push(d);
            });

            const angle = alignBuildings
                ? getBuildingAngle(building)
                : 0;

            const radians = -angle * Math.PI / 180;

            const cos = Math.cos(radians);
            const sin = Math.sin(radians);

            const rotatedPoints = allPoints.map(point => {

                const x = point[0];
                const y = point[1];

                return [
                    x * cos - y * sin,
                    x * sin + y * cos
                ];
            });

            const minX = Math.min(...rotatedPoints.map(p => p[0]));
            const maxX = Math.max(...rotatedPoints.map(p => p[0]));

            const minY = Math.min(...rotatedPoints.map(p => p[1]));
            const maxY = Math.max(...rotatedPoints.map(p => p[1]));

            return {
                paths,
                angle,
                width: maxX - minX,
                height: maxY - minY
            };
        }

        // Построение композиции

        function buildComposition() {

            animationLayer.innerHTML = '';
            animatedGroups = [];

            const sortedBuildings = [...getSelectedBuildings()].sort(
                (a, b) =>
                    (Number(b.properties.area_real) || 0) -
                    (Number(a.properties.area_real) || 0)
            );

            const alignBuildings = alignCheckbox.checked;

            const areaWidth = Math.max(
                320,
                mapArea.clientWidth
            );

            const globalScale = Math.min(
                1,
                (areaWidth - 40) / COMPOSITION_WIDTH
            );

            let currentX = 20;
            let currentY = 20;
            let rowHeight = 0;

            const preparedBuildings = sortedBuildings.map(building => ({
                building,
                geometry: createBuildingGeometry(
                    building,
                    alignBuildings
                )
            }));

            preparedBuildings.forEach(item => {

                const { building, geometry } = item;

                const width = geometry.width;
                const height = geometry.height;

                if (currentX + width + 20 > COMPOSITION_WIDTH) {

                    currentX = 20;
                    currentY += rowHeight + BUILDING_GAP;
                    rowHeight = 0;
                }

                rowHeight = Math.max(rowHeight, height);

                const targetX =
                    (currentX + width / 2) * globalScale;

                const targetY =
                    (currentY + height / 2) * globalScale;

                const radians =
                    -geometry.angle * Math.PI / 180;

                const cos = Math.cos(radians);
                const sin = Math.sin(radians);

                const targetMatrix = [
                    globalScale * cos,
                    globalScale * sin,
                    -globalScale * sin,
                    globalScale * cos,
                    targetX,
                    targetY
                ];

                const mapMatrix = getMapMatrix(building);

                const group = document.createElementNS(
                    svgNS,
                    'g'
                );

                group.dataset.buildingId =
                    building.properties._id;

                group.style.pointerEvents = 'visiblePainted';
                group.style.cursor = 'pointer';

                const paths = [];

                geometry.paths.forEach(d => {

                    const path = document.createElementNS(
                        svgNS,
                        'path'
                    );

                    path.setAttribute('d', d);
                    path.setAttribute('fill', COLORS.building);
                    path.setAttribute('stroke', 'none');
                    path.setAttribute('fill-rule', 'evenodd');

                    path.style.transition =
                        'fill 120ms ease, stroke 120ms ease';

                    path.style.pointerEvents = 'visiblePainted';

                    group.appendChild(path);
                    paths.push(path);
                });

                // Подсветка и информация при наведении

                group.addEventListener('pointerenter', event => {

                    paths.forEach(path => {
                        path.setAttribute('fill', COLORS.buildingHover);
                        path.setAttribute('stroke', COLORS.stroke);
                        path.setAttribute('stroke-width', '1.5');
                    });

                    showTooltip(
                        building.properties,
                        event.clientX,
                        event.clientY
                    );
                });

                group.addEventListener('pointermove', event => {

                    showTooltip(
                        building.properties,
                        event.clientX,
                        event.clientY
                    );
                });

                group.addEventListener('pointerleave', () => {

                    paths.forEach(path => {
                        path.setAttribute('fill', COLORS.building);
                        path.setAttribute('stroke', 'none');
                    });

                    hideTooltip();
                });

                const startMatrix = mapMatrix;

                group.setAttribute(
                    'transform',
                    matrixToString(startMatrix)
                );

                animationLayer.appendChild(group);

                animatedGroups.push({
                    element: group,
                    mapMatrix,
                    targetMatrix
                });

                currentX += width + BUILDING_GAP;
            });

            const compositionHeight =
                (currentY + rowHeight + 30) * globalScale;

            animationLayer.setAttribute(
                'viewBox',
                `0 0 ${areaWidth} ${compositionHeight}`
            );

            animationLayer.style.width = '100%';
            animationLayer.style.height =
                `${compositionHeight}px`;

            return {
                height: compositionHeight,
                count: sortedBuildings.length
            };
        }

        // Анимация

        function animateBuildings(direction) {

            return new Promise(resolve => {

                const startTime = performance.now();

                const fromKey = direction === 'sorted'
                    ? 'mapMatrix'
                    : 'targetMatrix';

                const toKey = direction === 'sorted'
                    ? 'targetMatrix'
                    : 'mapMatrix';

                function frame(now) {

                    const progress = Math.min(
                        (now - startTime) / ANIMATION_DURATION,
                        1
                    );

                    const eased = easeInOut(progress);

                    animatedGroups.forEach(item => {

                        const matrix = interpolateMatrix(
                            item[fromKey],
                            item[toKey],
                            eased
                        );

                        item.element.setAttribute(
                            'transform',
                            matrixToString(matrix)
                        );
                    });

                    if (progress < 1) {
                        requestAnimationFrame(frame);
                    } else {
                        resolve();
                    }
                }

                requestAnimationFrame(frame);
            });
        }

        // Видимость зданий на карте

        function setMapBuildingsVisible(visible) {

            map.setLayoutProperty(
                'buildings-fill',
                'visibility',
                visible ? 'visible' : 'none'
            );
        }

        function clearMapHover() {

            if (hoveredMapId !== null) {

                map.setFeatureState(
                    {
                        source: 'buildings',
                        id: hoveredMapId
                    },
                    { hover: false }
                );

                hoveredMapId = null;
            }

            hideTooltip();
        }

        function setControlsDisabled(disabled) {

            modeButtons.forEach(button => {
                button.disabled = disabled;
            });

            districtSelect.disabled = disabled;
            alignCheckbox.disabled = disabled;
        }

        // Sorted

        async function showSorted() {

            if (isAnimating) return;

            isAnimating = true;
            setControlsDisabled(true);

            clearMapHover();

            sharesView.style.display = 'none';

            map.resize();

            setMapBuildingsVisible(false);

            buildComposition();

            animationLayer.style.display = 'block';

            await animateBuildings('sorted');

            mapArea.classList.add('sorted-mode');

            mapView.style.visibility = 'hidden';

            currentModeName = 'sorted';
            currentMode.textContent = 'Сортировка';

            isAnimating = false;
            setControlsDisabled(false);
        }

        function refreshSorted() {

            if (currentModeName !== 'sorted') return;

            buildComposition();

            animatedGroups.forEach(item => {

                item.element.setAttribute(
                    'transform',
                    matrixToString(item.targetMatrix)
                );
            });
        }

        // Map

        async function showMap() {

            if (isAnimating) return;

            if (currentModeName === 'map') return;

            if (currentModeName === 'shares') {

                sharesView.style.display = 'none';
                mapView.style.visibility = 'visible';

                setMapBuildingsVisible(true);

                currentModeName = 'map';
                currentMode.textContent = 'Карта';

                map.resize();

                return;
            }

            isAnimating = true;
            setControlsDisabled(true);

            mapArea.classList.remove('sorted-mode');

            mapView.style.visibility = 'visible';

            map.resize();

            const width = Math.max(320, mapArea.clientWidth);
            const height = Math.max(300, mapArea.clientHeight);

            animationLayer.style.position = 'absolute';
            animationLayer.style.top = '0';
            animationLayer.style.left = '0';
            animationLayer.style.height = '100%';

            animationLayer.setAttribute(
                'viewBox',
                `0 0 ${width} ${height}`
            );

            animatedGroups.forEach(item => {

                const building = buildings.features.find(
                    feature =>
                        feature.properties._id ===
                        Number(item.element.dataset.buildingId)
                );

                if (building) {
                    item.mapMatrix = getMapMatrix(building);
                }
            });

            await animateBuildings('map');

            animationLayer.innerHTML = '';
            animationLayer.style.display = 'none';

            setMapBuildingsVisible(true);

            currentModeName = 'map';
            currentMode.textContent = 'Карта';

            isAnimating = false;
            setControlsDisabled(false);
        }

        // Shares

        function showShares() {

            if (isAnimating) return;

            clearMapHover();

            if (currentModeName === 'sorted') {

                mapArea.classList.remove('sorted-mode');

                animationLayer.innerHTML = '';
                animationLayer.style.display = 'none';
            }

            mapView.style.visibility = 'hidden';

            sharesView.style.display = 'flex';

            currentModeName = 'shares';
            currentMode.textContent = 'Shares';
        }

        // Переключение режимов

        modeButtons.forEach(button => {

            button.addEventListener('click', async () => {

                const mode = button.dataset.mode;

                modeButtons.forEach(btn => {
                    btn.classList.remove('active');
                });

                button.classList.add('active');

                if (mode === 'map') {

                    await showMap();

                } else if (mode === 'sorted') {

                    if (currentModeName !== 'sorted') {
                        await showSorted();
                    }

                } else if (mode === 'shares') {

                    showShares();
                }
            });
        });

        // Выбор района

        districtSelect.addEventListener('change', () => {

            const selected = districtSelect.value;

            clearMapHover();

            if (selected === 'all') {

                map.setFilter('buildings-fill', null);

                map.flyTo({
                    center: [33.36, 45.19],
                    zoom: 12,
                    duration: 1500
                });

            } else {

                const filter = [
                    '==',
                    ['get', 'district'],
                    selected
                ];

                map.setFilter('buildings-fill', filter);

                const district = districts.features.find(
                    feature =>
                        feature.properties.name === selected
                );

                if (district) {

                    map.fitBounds(turf.bbox(district), {
                        padding: 60,
                        duration: 1500,
                        maxZoom: 15
                    });
                }
            }

            updateCount();

            if (currentModeName === 'sorted') {
                refreshSorted();
            }
        });

        // Выравнивание

        alignCheckbox.addEventListener('change', () => {

            if (currentModeName === 'sorted') {
                refreshSorted();
            }
        });

        // Изменение размера окна

        window.addEventListener('resize', () => {

            map.resize();

            if (currentModeName === 'sorted') {
                refreshSorted();
            }
        });

        console.log('Проект загружен');

    } catch (error) {

        console.error('Ошибка:', error);
    }
});

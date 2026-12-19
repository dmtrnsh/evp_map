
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

map.on('load', async () => {
    try {
        // Загружаем оба набора данных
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
        console.log('Районов:', districts.features.length);

        // Создаём внутреннюю точку каждого здания
        // и определяем район, в котором оно находится
        buildings.features.forEach(building => {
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

        // Добавляем источник зданий
        map.addSource('buildings', {
            type: 'geojson',
            data: buildings
        });

        // Заливка зданий
        map.addLayer({
            id: 'buildings-fill',
            type: 'fill',
            source: 'buildings',
            paint: {
                'fill-color': '#65758b',
                'fill-opacity': 0.75
            }
        });

        // Контуры зданий
        map.addLayer({
            id: 'buildings-outline',
            type: 'line',
            source: 'buildings',
            paint: {
                'line-color': '#394452',
                'line-width': 0.4
            }
        });

        // Счётчик зданий
        const objectCount = document.getElementById('object-count');

        function updateCount() {
            const selected = document.getElementById('district-select').value;

            const filtered = selected === 'all'
                ? buildings.features
                : buildings.features.filter(
                    feature => feature.properties.district === selected
                );

            objectCount.textContent =
                filtered.length.toLocaleString('ru-RU') + ' зданий';
        }

        // Заполняем список районов
        const districtSelect = document.getElementById('district-select');

        districts.features
            .map(feature => feature.properties.name)
            .sort((a, b) => a.localeCompare(b, 'ru'))
            .forEach(name => {
                const option = document.createElement('option');
                option.value = name;
                option.textContent = name;
                districtSelect.appendChild(option);
            });

        // Фильтруем карту при выборе района
        
districtSelect.addEventListener('change', () => {
    const selected = districtSelect.value;

    if (selected === 'all') {
        // Показываем все здания
        map.setFilter('buildings-fill', null);
        map.setFilter('buildings-outline', null);

        // Возвращаем исходный масштаб и положение
        map.flyTo({
            center: [33.36, 45.19],
            zoom: 12,
            duration: 1500
        });

    } else {
        // Фильтруем здания
        const filter = ['==', ['get', 'district'], selected];

        map.setFilter('buildings-fill', filter);
        map.setFilter('buildings-outline', filter);

        // Находим выбранный район
        const district = districts.features.find(
            feature => feature.properties.name === selected
        );

        if (district) {
            // Определяем границы района
            const bounds = turf.bbox(district);

            // Приближаем карту к району
            map.fitBounds(bounds, {
                padding: 60,
                duration: 1500,
                maxZoom: 15
            });
        }
    }

    updateCount();
});


        updateCount();

        console.log('Распределение зданий по районам завершено');

    } catch (error) {
        console.error('Ошибка:', error);
    }
});

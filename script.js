
// Находим все кнопки переключения
const buttons = document.querySelectorAll(".mode-button");

// Находим элементы страницы
const currentMode = document.getElementById("current-mode");
const title = document.getElementById("visualization-title");
const description = document.getElementById("visualization-description");

// Описания режимов
const modes = {
    map: {
        name: "Карта",
        title: "Карта городской застройки",
        description: "Здесь появятся контуры всех зданий Евпатории"
    },

    shares: {
        name: "Структура",
        title: "Структура городской застройки",
        description: "Здесь появится распределение зданий по категориям"
    },

    sorted: {
        name: "Сортировка",
        title: "Здания по площади",
        description: "Здесь здания будут выстроены от самых больших к самым маленьким"
    }
};

// Обрабатываем нажатия на кнопки
buttons.forEach(button => {

    button.addEventListener("click", () => {

        // Получаем название выбранного режима
        const mode = button.dataset.mode;

        // Убираем выделение со всех кнопок
        buttons.forEach(item => {
            item.classList.remove("active");
        });

        // Выделяем выбранную кнопку
        button.classList.add("active");

        // Меняем информацию на странице
        currentMode.textContent = modes[mode].name;
        title.textContent = modes[mode].title;
        description.textContent = modes[mode].description;

    });

});

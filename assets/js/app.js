(() => {
  'use strict';

  const STORAGE_KEY = 'focus_todo_tasks_v2';
  const SETTINGS_KEY = 'focus_todo_settings_v2';

  // Вспомогательные функции работы с локальными датами (без смещения UTC)
  function toDateKey(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function parseDateKey(key) {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  function addDays(dateKey, delta) {
    const dt = parseDateKey(dateKey);
    dt.setDate(dt.getDate() + delta);
    return toDateKey(dt);
  }

  function getTodayKey() {
    return toDateKey(new Date());
  }

  // Состояние приложения
  const state = {
    tasks: [],
    selectedDate: getTodayKey(), // Автоматически берет текущую системную дату устройства
    filter: 'all',
    search: '',
    isLoading: true,
    lastDeleted: null,
    toastTimer: null,
    settings: {
      theme: 'paper',
      accent: '#2563eb',
      radius: 'md'
    }
  };

  // DOM-элементы
  const els = {
    themePanel: document.getElementById('themePanel'),
    toggleThemePanelBtn: document.getElementById('toggleThemePanelBtn'),
    customAccentInput: document.getElementById('customAccentInput'),

    prevDayBtn: document.getElementById('prevDayBtn'),
    nextDayBtn: document.getElementById('nextDayBtn'),
    todayBtn: document.getElementById('todayBtn'),
    datePickerInput: document.getElementById('datePickerInput'),
    currentDateTitle: document.getElementById('currentDateTitle'),
    currentWeekdaySub: document.getElementById('currentWeekdaySub'),
    dayRelativeBadge: document.getElementById('dayRelativeBadge'),
    weekStrip: document.getElementById('weekStrip'),

    progressStats: document.getElementById('progressStats'),
    progressFill: document.getElementById('progressFill'),

    taskForm: document.getElementById('taskForm'),
    taskInput: document.getElementById('taskInput'),
    tagSelect: document.getElementById('tagSelect'),
    prioritySelect: document.getElementById('prioritySelect'),

    searchInput: document.getElementById('searchInput'),
    clearCompletedBtn: document.getElementById('clearCompletedBtn'),
    countAll: document.getElementById('countAll'),
    countActive: document.getElementById('countActive'),
    countDone: document.getElementById('countDone'),

    skeletonContainer: document.getElementById('skeletonContainer'),
    taskList: document.getElementById('taskList'),
    emptyState: document.getElementById('emptyState'),
    emptyTitle: document.getElementById('emptyTitle'),
    emptyDesc: document.getElementById('emptyDesc'),

    undoToast: document.getElementById('undoToast'),
    toastMessage: document.getElementById('toastMessage'),
    undoDeleteBtn: document.getElementById('undoDeleteBtn')
  };

  // Загрузка и сохранение данных
  function loadState() {
    try {
      const savedSettings = JSON.parse(localStorage.getItem(SETTINGS_KEY));
      if (savedSettings) {
        state.settings = { ...state.settings, ...savedSettings };
      }
    } catch (_) {}

    try {
      const savedTasks = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (Array.isArray(savedTasks)) {
        state.tasks = savedTasks;
      } 
    } catch (_) {
      state.tasks = [];
    }
  }

  function saveTasks() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.tasks));
  }

  function saveSettings() {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
  }

  // Управление темой и :root переменными
  function hexToRgb(hex) {
    const clean = hex.replace('#', '');
    const num = parseInt(clean, 16);
    return {
      r: (num >> 16) & 255,
      g: (num >> 8) & 255,
      b: num & 255
    };
  }

  function darkenHex(hex, amount = 22) {
    const { r, g, b } = hexToRgb(hex);
    const clamp = (v) => Math.max(0, Math.min(255, v));
    const nr = clamp(r - amount).toString(16).padStart(2, '0');
    const ng = clamp(g - amount).toString(16).padStart(2, '0');
    const nb = clamp(b - amount).toString(16).padStart(2, '0');
    return `#${nr}${ng}${nb}`;
  }

  function getContrastColor(hex) {
    const { r, g, b } = hexToRgb(hex);
    const yiq = (r * 299 + g * 587 + b * 114) / 1000;
    return yiq >= 155 ? '#111827' : '#ffffff';
  }

  function applyDesignTokens() {
    const root = document.documentElement;
    const { theme, accent, radius } = state.settings;

    root.setAttribute('data-theme', theme);
    root.setAttribute('data-radius', radius);

    const { r, g, b } = hexToRgb(accent);
    root.style.setProperty('--accent', accent);
    root.style.setProperty('--accent-hover', darkenHex(accent, 24));
    root.style.setProperty('--accent-soft', `rgba(${r}, ${g}, ${b}, 0.14)`);
    root.style.setProperty('--accent-contrast', getContrastColor(accent));

    els.customAccentInput.value = accent;

    document.querySelectorAll('[data-theme-value]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.themeValue === theme);
    });
    document.querySelectorAll('[data-radius-value]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.radiusValue === radius);
    });
    document.querySelectorAll('.swatch').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.accent.toLowerCase() === accent.toLowerCase());
    });
  }

  // Управление скелетами загрузки
  function setLoadingState(loading) {
    state.isLoading = loading;
    els.skeletonContainer.hidden = !loading;
    if (loading) {
      els.taskList.hidden = true;
      els.emptyState.hidden = true;
    } else {
      renderTasks();
    }
  }

  function triggerSkeletonDemo(duration = 900) {
    setLoadingState(true);
    window.setTimeout(() => {
      setLoadingState(false);
    }, duration);
  }

  // Рендеринг блока дат и недели
  function renderDayNavigation() {
    const selected = parseDateKey(state.selectedDate);
    const todayKey = getTodayKey();
    const yesterdayKey = addDays(todayKey, -1);
    const tomorrowKey = addDays(todayKey, 1);

    const dateFormatter = new Intl.DateTimeFormat('ru-RU', {
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });
    const weekdayFormatter = new Intl.DateTimeFormat('ru-RU', {
      weekday: 'long'
    });

    els.currentDateTitle.textContent = dateFormatter.format(selected);
    els.currentWeekdaySub.textContent = weekdayFormatter.format(selected);
    els.datePickerInput.value = state.selectedDate;

    // Относительный бейдж
    if (state.selectedDate === todayKey) {
      els.dayRelativeBadge.textContent = 'Сегодня';
      els.dayRelativeBadge.hidden = false;
      els.todayBtn.hidden = true;
    } else if (state.selectedDate === yesterdayKey) {
      els.dayRelativeBadge.textContent = 'Вчера';
      els.dayRelativeBadge.hidden = false;
      els.todayBtn.hidden = false;
    } else if (state.selectedDate === tomorrowKey) {
      els.dayRelativeBadge.textContent = 'Завтра';
      els.dayRelativeBadge.hidden = false;
      els.todayBtn.hidden = false;
    } else {
      els.dayRelativeBadge.hidden = true;
      els.todayBtn.hidden = false;
    }

    // Недельная лента (3 дня до выбранного и 3 дня после)
    const shortWeekday = new Intl.DateTimeFormat('ru-RU', { weekday: 'short' });
    els.weekStrip.innerHTML = '';

    for (let offset = -3; offset <= 3; offset++) {
      const key = addDays(state.selectedDate, offset);
      const dt = parseDateKey(key);
      const hasTasks = state.tasks.some((t) => t.date === key && !t.completed);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'day-pill';
      if (key === state.selectedDate) btn.classList.add('is-selected');
      if (key === todayKey) btn.classList.add('is-today');
      if (hasTasks) btn.classList.add('has-tasks');

      btn.innerHTML = `
        <span class="day-pill-name">${shortWeekday.format(dt)}</span>
        <span class="day-pill-num">${dt.getDate()}</span>
        <span class="day-pill-dot" aria-hidden="true"></span>
      `;
      btn.addEventListener('click', () => switchDay(key));
      els.weekStrip.appendChild(btn);
    }
  }

  function switchDay(newDateKey) {
    if (!newDateKey) return;
    state.selectedDate = newDateKey;
    renderDayNavigation();
    renderTasks();
  }

  // Рендеринг задач выбранного дня
  function renderTasks() {
    if (state.isLoading) return;

    const dayTasks = state.tasks.filter((t) => t.date === state.selectedDate);
    const completedCount = dayTasks.filter((t) => t.completed).length;
    const totalCount = dayTasks.length;
    const activeCount = totalCount - completedCount;

    // Счетчики и прогресс
    els.countAll.textContent = totalCount;
    els.countActive.textContent = activeCount;
    els.countDone.textContent = completedCount;
    els.clearCompletedBtn.hidden = completedCount === 0;

    const percent = totalCount === 0 ? 0 : Math.round((completedCount / totalCount) * 100);
    els.progressStats.textContent = `${completedCount} из ${totalCount} (${percent}%)`;
    els.progressFill.style.width = `${percent}%`;

    // Фильтрация и поиск
    const query = state.search.trim().toLowerCase();
    const visibleTasks = dayTasks.filter((task) => {
      if (state.filter === 'active' && task.completed) return false;
      if (state.filter === 'completed' && !task.completed) return false;
      if (query && !task.text.toLowerCase().includes(query) && !task.tag.toLowerCase().includes(query)) {
        return false;
      }
      return true;
    });

    els.taskList.innerHTML = '';

    if (visibleTasks.length === 0) {
      els.taskList.hidden = true;
      els.emptyState.hidden = false;
      if (dayTasks.length > 0) {
        els.emptyTitle.textContent = 'Ничего не найдено';
        els.emptyDesc.textContent = 'Попробуйте изменить фильтр или поисковый запрос.';
      } else {
        els.emptyTitle.textContent = 'На этот день задач пока нет';
        els.emptyDesc.textContent = 'Добавьте первую задачу выше или переключитесь на другой день.';
      }
      return;
    }

    els.emptyState.hidden = true;
    els.taskList.hidden = false;

    visibleTasks.forEach((task) => {
      const li = document.createElement('li');
      li.className = `task-item${task.completed ? ' is-completed' : ''}`;
      li.dataset.id = task.id;

      li.innerHTML = `
        <span class="drag-handle" title="Перетащить" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
            <circle cx="9" cy="6" r="1.5"/><circle cx="15" cy="6" r="1.5"/>
            <circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/>
            <circle cx="9" cy="18" r="1.5"/><circle cx="15" cy="18" r="1.5"/>
          </svg>
        </span>
        <input type="checkbox" class="task-checkbox" ${task.completed ? 'checked' : ''} aria-label="Отметить выполненной" />
        <div class="task-content">
          <span class="task-title"></span>
        </div>
        <div class="task-badges">
          <span class="priority-dot priority-${task.priority}" title="Приоритет: ${task.priority}"></span>
          <span class="tag-badge"></span>
        </div>
        <button type="button" class="delete-btn" title="Удалить задачу" aria-label="Удалить задачу">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="3 6 5 6 21 6" />
            <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
            <path d="M10 11v6" /><path d="M14 11v6" />
          </svg>
        </button>
      `;

      const titleEl = li.querySelector('.task-title');
      titleEl.textContent = task.text;
      li.querySelector('.tag-badge').textContent = task.tag;

      // Чекбокс выполнения
      li.querySelector('.task-checkbox').addEventListener('change', (e) => {
        task.completed = e.target.checked;
        saveTasks();
        renderDayNavigation();
        renderTasks();
      });

      // Двойной клик — редактирование
      titleEl.addEventListener('dblclick', () => {
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'task-edit-input';
        input.value = task.text;

        const commitEdit = () => {
          const nextText = input.value.trim();
          if (nextText) {
            task.text = nextText;
            saveTasks();
          }
          renderTasks();
        };

        input.addEventListener('blur', commitEdit);
        input.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter') commitEdit();
          if (ev.key === 'Escape') renderTasks();
        });

        titleEl.replaceWith(input);
        input.focus();
        input.select();
      });

      // Удаление задачи
      li.querySelector('.delete-btn').addEventListener('click', () => {
        deleteTask(task.id);
      });

      els.taskList.appendChild(li);
    });
  }

  function deleteTask(id) {
    const index = state.tasks.findIndex((t) => t.id === id);
    if (index === -1) return;

    const [removed] = state.tasks.splice(index, 1);
    state.lastDeleted = { task: removed, index };
    saveTasks();
    renderDayNavigation();
    renderTasks();
    showUndoToast(`Задача «${removed.text.slice(0, 28)}${removed.text.length > 28 ? '…' : ''}» удалена`);
  }

  function showUndoToast(message) {
    els.toastMessage.textContent = message;
    els.undoToast.hidden = false;
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      els.undoToast.hidden = true;
      state.lastDeleted = null;
    }, 4500);
  }

  // Инициализация событий
  function bindEvents() {
    els.toggleThemePanelBtn.addEventListener('click', () => {
      const isHidden = els.themePanel.hidden;
      els.themePanel.hidden = !isHidden;
      els.toggleThemePanelBtn.setAttribute('aria-expanded', String(isHidden));
    });


    document.querySelectorAll('[data-theme-value]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.settings.theme = btn.dataset.themeValue;
        saveSettings();
        applyDesignTokens();
      });
    });

    document.querySelectorAll('[data-radius-value]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.settings.radius = btn.dataset.radiusValue;
        saveSettings();
        applyDesignTokens();
      });
    });

    document.querySelectorAll('.swatch').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.settings.accent = btn.dataset.accent;
        saveSettings();
        applyDesignTokens();
      });
    });

    els.customAccentInput.addEventListener('input', (e) => {
      state.settings.accent = e.target.value;
      saveSettings();
      applyDesignTokens();
    });

    // Переключение дней
    els.prevDayBtn.addEventListener('click', () => switchDay(addDays(state.selectedDate, -1)));
    els.nextDayBtn.addEventListener('click', () => switchDay(addDays(state.selectedDate, 1)));
    els.todayBtn.addEventListener('click', () => switchDay(getTodayKey()));
    els.datePickerInput.addEventListener('change', (e) => {
      if (e.target.value) switchDay(e.target.value);
    });

    // Добавление задачи
    els.taskForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = els.taskInput.value.trim();
      if (!text) return;

      state.tasks.unshift({
        id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
        text,
        completed: false,
        tag: els.tagSelect.value,
        priority: els.prioritySelect.value,
        date: state.selectedDate
      });

      els.taskInput.value = '';
      saveTasks();
      renderDayNavigation();
      renderTasks();
    });

    // Фильтры и поиск
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.filter = btn.dataset.filter;
        renderTasks();
      });
    });

    els.searchInput.addEventListener('input', (e) => {
      state.search = e.target.value;
      renderTasks();
    });

    els.clearCompletedBtn.addEventListener('click', () => {
      state.tasks = state.tasks.filter((t) => !(t.date === state.selectedDate && t.completed));
      saveTasks();
      renderDayNavigation();
      renderTasks();
    });

    els.undoDeleteBtn.addEventListener('click', () => {
      if (!state.lastDeleted) return;
      const { task, index } = state.lastDeleted;
      state.tasks.splice(index, 0, task);
      state.lastDeleted = null;
      els.undoToast.hidden = true;
      saveTasks();
      renderDayNavigation();
      renderTasks();
    });

    // Drag-and-drop через SortableJS
    if (window.Sortable) {
      new Sortable(els.taskList, {
        animation: 160,
        handle: '.drag-handle',
        onEnd: () => {
          const orderedIds = Array.from(els.taskList.children).map((li) => li.dataset.id);
          const otherDaysTasks = state.tasks.filter((t) => t.date !== state.selectedDate);
          const currentDayMap = new Map(
            state.tasks.filter((t) => t.date === state.selectedDate).map((t) => [t.id, t])
          );
          const reorderedCurrent = orderedIds.map((id) => currentDayMap.get(id)).filter(Boolean);
          state.tasks = [...reorderedCurrent, ...otherDaysTasks];
          saveTasks();
        }
      });
    }
  }

  // Старт приложения
  loadState();
  applyDesignTokens();
  bindEvents();
  renderDayNavigation();
  // Показываем скелеты при первичном рендере до полной готовности шрифтов/DOM
  triggerSkeletonDemo(450);
})();

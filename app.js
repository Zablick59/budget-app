let { transactions, categories, accounts, recentColors, visibility, wishlist } = FinanceData.load();
const money = FinanceData.format;
const cents = FinanceData.cents;
const chartRubles = amountInKopecks => money(Math.round(amountInKopecks / 100));
const escapeHTML = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
function currentData() { return { transactions, categories, accounts, recentColors, visibility, wishlist }; }
function persistChanges(patch, restoring = false, onError = message => alert(message)) {
    try {
        const saved = FinanceData.save({ ...currentData(), ...patch }, restoring);
        ({ transactions, categories, accounts, recentColors, visibility, wishlist } = saved);
        document.getElementById('storage-notice').hidden = true;
        return true;
    } catch (error) {
        onError(error.message);
        return false;
    }
}
function localDateString(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
function dateFromString(value) {
    const [y, m, d] = value.split('-').map(Number);
    return new Date(y, m - 1, d);
}
function validateTransaction(tx, original = null) {
    if (tx.amount === null || tx.amount <= 0) return 'Введите сумму больше нуля, максимум с двумя знаками после запятой.';
    if (!FinanceData.validDate(tx.date)) return 'Укажите корректную дату.';
    if (!accounts.some(a => a.id === tx.from) && tx.from !== original?.from) return 'Выберите счёт.';
    if (tx.type === 'transfer') {
        if (!accounts.some(a => a.id === tx.to) && tx.to !== original?.to) return 'Выберите счёт получателя.';
        if (tx.from === tx.to) return 'Выберите два разных счёта для перевода.';
    } else if (!(categories[tx.type] || []).some(c => c.id === tx.categoryId) && tx.categoryId !== original?.categoryId) {
        return 'Создайте или выберите категорию.';
    }
    return '';
}

const eyeOpenSVG = `<svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>`;
const eyeClosedSVG = `<svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>`;

let selectedColor = 'hsl(0, 100%, 50%)';
let currentType = 'expense';
let editingTxId = null;

let currentView = 'main';
let analyticsType = 'expense';

const form = document.getElementById('transaction-form');
const appScroll = document.getElementById('app-container');
const categorySelect = document.getElementById('category-select');
const dateInput = document.getElementById('tx-date');
const fromAccountLabel = document.getElementById('from-account-label');
const hueSlider = document.getElementById('hue-slider');
const catPreviewIcon = document.getElementById('cat-preview-icon');
const newCatIconInput = document.getElementById('new-cat-icon');

function init() {
    if (FinanceData.error) {
        const notice = document.getElementById('storage-notice');
        notice.textContent = FinanceData.error;
        notice.hidden = false;
    }
    renderCategories(categorySelect, currentType);
    renderAccountSelects();
    updatePreviewColor();
    renderRecentColors();
    setCurrentDate();
    setTimeout(updateSliders, 50);
    updateUI();
}

function updateSliders() {
    document.querySelectorAll('.tabs-wrapper').forEach(wrapper => {
        const activeTab = wrapper.querySelector('.tab.active');
        const slider = wrapper.querySelector('.tab-slider');
        if (activeTab && slider) {
            slider.style.width = activeTab.offsetWidth + 'px';
            slider.style.transform = `translateX(${activeTab.offsetLeft}px)`;
        }
    });
}

window.addEventListener('resize', updateSliders);

window.switchView = function(view) {
    currentView = view;
    document.getElementById('main-view').style.display = view === 'main' ? 'block' : 'none';
    document.getElementById('analytics-view').style.display = view === 'analytics' ? 'block' : 'none';
    document.getElementById('wishlist-view').style.display = view === 'wishlist' ? 'block' : 'none';
    
    document.getElementById('nav-main').classList.toggle('active', view === 'main');
    document.getElementById('nav-analytics').classList.toggle('active', view === 'analytics');
    document.getElementById('nav-wishlist').classList.toggle('active', view === 'wishlist');
    document.querySelectorAll('.bottom-nav .nav-item').forEach(item => item.setAttribute('aria-current', item.classList.contains('active') ? 'page' : 'false'));
    if (view === 'wishlist') window.WishlistUI?.render();
    
    setTimeout(updateSliders, 10);
    if (view === 'analytics') {
        fitWeekLabel();
        updateAnalytics();
    }
};

document.getElementById('brand-home').addEventListener('click', event => {
    event.preventDefault();
    switchView('main');
    appScroll.scrollTo(0, 0);
});

document.querySelectorAll('#tx-tabs-wrapper .tab').forEach(tab => {
    tab.addEventListener('click', (e) => {
        const wrapper = e.target.closest('.tabs-wrapper');
        wrapper.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
        e.target.classList.add('active');
        currentType = e.target.dataset.type;

        document.getElementById('to-account-group').style.display = currentType === 'transfer' ? 'block' : 'none';
        document.getElementById('category-group').style.display = currentType === 'transfer' ? 'none' : 'block';
        fromAccountLabel.innerText = currentType === 'income' ? 'Куда:' : 'Откуда:';
        
        renderCategories(categorySelect, currentType);
        updateSliders();
    });
});

document.querySelectorAll('.analytics-type-tab').forEach(btn => {
    btn.addEventListener('click', (e) => {
        const wrapper = e.target.closest('.tabs-wrapper');
        wrapper.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
        e.target.classList.add('active');
        analyticsType = e.target.dataset.type;
        updateAnalytics();
    });
});

const periodTabs = document.querySelectorAll('.analytics-period-tab');
const periodDialog = document.getElementById('analytics-period-dialog');
const periodTitle = document.getElementById('analytics-period-title');
const periodForm = document.getElementById('analytics-period-form');
const periodPicker = document.getElementById('analytics-period-picker');
const periodYearField = document.getElementById('analytics-period-year-field');
const periodYear = document.getElementById('analytics-year');
const periodOptions = document.getElementById('analytics-period-options');
const periodCurrent = document.getElementById('analytics-period-current');
const periodReset = document.getElementById('analytics-period-reset');
const periodFrom = document.getElementById('analytics-date-from');
const periodTo = document.getElementById('analytics-date-to');
const periodError = document.getElementById('analytics-period-error');
const periodLabel = document.getElementById('analytics-period-label');
const periodLines = periodLabel.querySelector('.analytics-period-lines');
const periodText = document.getElementById('analytics-period-text');
const periodDetail = document.getElementById('analytics-period-detail');
const periodDash = document.getElementById('analytics-period-dash');
const periodEndText = document.getElementById('analytics-period-end-text');
const periodEndYear = document.getElementById('analytics-period-end-year');
const periodSteps = document.querySelectorAll('[data-period-step]');
const periodStepLabels = {
    day: ['Предыдущий день', 'Следующий день'],
    week: ['Предыдущая неделя', 'Следующая неделя'],
    month: ['Предыдущий месяц', 'Следующий месяц'],
    year: ['Предыдущий год', 'Следующий год']
};
const dayLabel = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' });
const monthName = new Intl.DateTimeFormat('ru-RU', { month: 'long' });
const periodStorageKey = 'budgetAnalyticsPeriod';
const rememberedPeriods = {};
let analyticsPeriod = { kind: 'month' };
try {
    const saved = JSON.parse(localStorage.getItem(periodStorageKey));
    for (const kind of ['day', 'week', 'month', 'year', 'custom']) {
        const range = saved?.ranges?.[kind];
        if (FinanceData.validDate(range?.start) && FinanceData.validDate(range?.end) && range.start <= range.end) {
            rememberedPeriods[kind] = { start: range.start, end: range.end };
        }
    }
    const kind = saved?.active;
    if (['day', 'week', 'month', 'year'].includes(kind) || (kind === 'custom' && rememberedPeriods.custom)) {
        analyticsPeriod = { kind, ...rememberedPeriods[kind] };
    }
} catch { /* Analytics still works if browser preferences are unavailable. */ }

function closePeriodDialog() {
    if (!periodDialog.open || periodDialog.classList.contains('is-closing')) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || !periodDialog.animate) {
        periodDialog.close();
        return;
    }

    // Keep the dialog in the top layer until its exit finishes, including on Safari.
    periodDialog.classList.add('is-closing');
    const animation = periodDialog.animate(
        [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(6px) scale(.96)' }],
        { duration: 150, easing: 'ease-out', fill: 'forwards' }
    );
    const finish = () => {
        if (periodDialog.classList.contains('is-closing')) periodDialog.close();
        animation.cancel();
    };
    animation.finished.then(finish, finish);
}

periodDialog.addEventListener('close', () => periodDialog.classList.remove('is-closing'));
periodDialog.addEventListener('cancel', event => {
    event.preventDefault();
    closePeriodDialog();
});

function selectAnalyticsPeriod(kind, range = rememberedPeriods[kind]) {
    if (periodDialog.classList.contains('is-closing')) return;
    if (range) rememberedPeriods[kind] = range;
    analyticsPeriod = { kind, ...range };
    try {
        localStorage.setItem(periodStorageKey, JSON.stringify({ active: kind, ranges: rememberedPeriods }));
    } catch { /* Keep the selection for the current page. */ }
    closePeriodDialog();
    updateAnalytics();
}

function selectCurrentPeriod(kind) {
    delete rememberedPeriods[kind];
    selectAnalyticsPeriod(kind);
}

function calendarPeriodRange(year, month) {
    return {
        start: localDateString(new Date(year, month ?? 0, 1)),
        end: localDateString(new Date(year, month === undefined ? 12 : month + 1, 0))
    };
}

function shiftedAnalyticsRange(kind, start, step) {
    const date = dateFromString(start);
    if (kind === 'month') date.setMonth(date.getMonth() + step, 1);
    else if (kind === 'year') date.setFullYear(date.getFullYear() + step, 0, 1);
    else date.setDate(date.getDate() + step * (kind === 'week' ? 7 : 1));
    return analyticsRangeForDate(kind, date);
}

for (const button of periodSteps) {
    button.addEventListener('click', () => {
        const { kind } = analyticsPeriod;
        if (kind === 'custom') return;
        const range = shiftedAnalyticsRange(kind, analyticsDateRange().start, Number(button.dataset.periodStep));
        if (FinanceData.validDate(range.start) && FinanceData.validDate(range.end)) selectAnalyticsPeriod(kind, range);
    });
}

function renderPeriodOptions(kind, year) {
    const saved = dateFromString(analyticsDateRange({ kind, ...rememberedPeriods[kind] }).start);
    const isMonth = kind === 'month';
    const choices = isMonth ? Array.from({ length: 12 }, (_, month) => month) : availableAnalyticsYears();
    periodOptions.replaceChildren(...choices.map(value => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn-secondary';
        const choiceYear = isMonth ? year : value;
        const { start, end } = calendarPeriodRange(choiceYear, isMonth ? value : undefined);
        button.textContent = isMonth ? monthName.format(dateFromString(start)) : String(choiceYear);
        const selected = choiceYear === saved.getFullYear() && (!isMonth || value === saved.getMonth());
        button.setAttribute('aria-pressed', String(selected));
        button.addEventListener('click', () => selectAnalyticsPeriod(kind, { start, end }));
        return button;
    }));
}

function availableAnalyticsYears() {
    const now = new Date().getFullYear();
    const years = new Set([now, now - 1]);
    for (const tx of transactions) years.add(Number(tx.date.slice(0, 4)));
    for (const range of Object.values(rememberedPeriods)) {
        years.add(Number(range.start.slice(0, 4)));
        years.add(Number(range.end.slice(0, 4)));
    }
    return [...years].sort((a, b) => b - a);
}

function openPeriodDialog(kind) {
    if (periodDialog.open) return;
    const custom = kind === 'custom';
    periodTitle.textContent = { custom: 'Диапазон дат', month: 'Выбрать месяц', year: 'Выбрать год' }[kind];
    periodForm.hidden = !custom;
    periodPicker.hidden = custom;
    periodYearField.hidden = kind !== 'month';
    periodError.hidden = true;
    if (custom) {
        periodReset.hidden = !rememberedPeriods.custom;
        const { start, end } = rememberedPeriods.custom ?? analyticsDateRange();
        periodFrom.value = start;
        periodTo.value = end;
        syncDateDisplay(periodFrom);
        syncDateDisplay(periodTo);
    } else {
        periodCurrent.textContent = kind === 'month' ? 'Этот месяц' : 'Этот год';
        periodCurrent.onclick = () => selectCurrentPeriod(kind);
        const { start } = analyticsDateRange({ kind, ...rememberedPeriods[kind] });
        const year = Number(start.slice(0, 4));
        if (kind === 'month') {
            periodYear.replaceChildren(...availableAnalyticsYears().map(value => new Option(value, value)));
            periodYear.value = year;
        }
        renderPeriodOptions(kind, year);
    }
    periodDialog.showModal();
    // Opening the sheet must not put focus on the native year or date picker.
    periodTitle.focus({ preventScroll: true });
}

const analyticsCalendar = document.getElementById('analytics-calendar');
analyticsCalendar.addEventListener('click', () => openPeriodDialog('custom'));
periodLabel.addEventListener('click', () => {
    const kind = analyticsPeriod.kind;
    if (kind === 'month' || kind === 'year') {
        openPeriodDialog(kind);
    } else {
        openPeriodDialog('custom');
    }
});
for (const button of periodDialog.querySelectorAll('[data-period-close]')) {
    button.addEventListener('click', closePeriodDialog);
}
periodReset.addEventListener('click', () => {
    delete rememberedPeriods.custom;
    selectAnalyticsPeriod('month');
});
periodYear.addEventListener('change', () => renderPeriodOptions('month', Number(periodYear.value)));
for (const input of [periodFrom, periodTo]) {
    input.addEventListener('input', () => { periodError.hidden = true; });
}
periodForm.addEventListener('submit', event => {
    event.preventDefault();
    const start = periodFrom.value;
    const end = periodTo.value;
    if (!FinanceData.validDate(start) || !FinanceData.validDate(end) || start > end) {
        periodError.textContent = 'Укажите две даты. Конечная дата должна быть не раньше начальной.';
        periodError.hidden = false;
        return;
    }
    selectAnalyticsPeriod('custom', { start, end });
});

for (const button of periodTabs) {
    const kind = button.dataset.period;
    let press = null;
    let held = false;
    const cancelHold = () => {
        clearTimeout(press?.timer);
        press = null;
    };
    button.addEventListener('click', event => {
        if (held && event.detail !== 0) return;
        selectAnalyticsPeriod(kind);
    });
    if (kind !== 'month' && kind !== 'year') continue;
    button.addEventListener('keydown', event => {
        if (event.key !== 'ArrowDown') return;
        event.preventDefault();
        openPeriodDialog(kind);
    });
    button.addEventListener('pointerdown', event => {
        if (!event.isPrimary || event.button !== 0) return;
        cancelHold();
        held = false;
        const { clientX, clientY, pointerId } = event;
        const timer = setTimeout(() => {
            held = true;
            press = null;
            openPeriodDialog(kind);
        }, 500);
        press = { clientX, clientY, pointerId, timer };
    });
    button.addEventListener('pointermove', event => {
        if (press?.pointerId === event.pointerId &&
            Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) > 10) cancelHold();
    });
    for (const event of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture', 'blur']) {
        button.addEventListener(event, cancelHold);
    }
    button.addEventListener('contextmenu', event => event.preventDefault());
}

function syncDateDisplay(input) {
    const display = input.parentElement.querySelector('.date-display');
    if (!display) return;
    display.textContent = FinanceData.validDate(input.value)
        ? input.value.split('-').reverse().join('.') : 'Выберите дату';
}
for (const input of document.querySelectorAll('.date-field input[type="date"]')) {
    input.addEventListener('input', () => syncDateDisplay(input));
    input.addEventListener('change', () => syncDateDisplay(input));
    input.addEventListener('click', () => {
        // showPicker lets the whole field open the calendar in desktop browsers too.
        try { input.showPicker?.(); } catch { /* iOS opens its native picker itself. */ }
    });
}
function setCurrentDate() {
    dateInput.value = localDateString(new Date());
    syncDateDisplay(dateInput);
}
function moveDate(days) {
    if (!FinanceData.validDate(dateInput.value)) return;
    const date = dateFromString(dateInput.value);
    date.setDate(date.getDate() + days);
    const nextDate = localDateString(date);
    if (FinanceData.validDate(nextDate)) {
        dateInput.value = nextDate;
        syncDateDisplay(dateInput);
    }
}
document.getElementById('date-prev').addEventListener('click', () => moveDate(-1));
document.getElementById('date-next').addEventListener('click', () => moveDate(1));

function getAccountName(id) {
    const acc = accounts.find(a => a.id === id);
    return acc ? acc.name : 'Удаленный счет';
}

function renderAccountSelects() {
    const selects = ['from-account', 'to-account', 'edit-from-account', 'edit-to-account'];
    selects.forEach(selId => {
        const el = document.getElementById(selId);
        if(!el) return;
        const currentVal = el.value;
        el.innerHTML = '';
        accounts.forEach(acc => {
            const opt = document.createElement('option');
            opt.value = acc.id;
            opt.innerText = acc.name;
            el.appendChild(opt);
        });
        if ([...el.options].some(o => o.value === currentVal)) el.value = currentVal;
    });
}

function renderHistoryFilter() {
    const filterEl = document.getElementById('history-filter');
    const currentVal = filterEl.value;
    filterEl.innerHTML = '<option value="all">Все</option><option value="transfer">🔄 Переводы</option>';
    
    if (categories.expense && categories.expense.length) {
        const expGroup = document.createElement('optgroup');
        expGroup.label = 'Расходы';
        categories.expense.forEach(c => {
            const opt = document.createElement('option');
            opt.value = c.id;
            opt.innerText = `${c.icon} ${c.name}`;
            expGroup.appendChild(opt);
        });
        filterEl.appendChild(expGroup);
    }

    if (categories.income && categories.income.length) {
        const incGroup = document.createElement('optgroup');
        incGroup.label = 'Доходы';
        categories.income.forEach(c => {
            const opt = document.createElement('option');
            opt.value = c.id;
            opt.innerText = `${c.icon} ${c.name}`;
            incGroup.appendChild(opt);
        });
        filterEl.appendChild(incGroup);
    }

    if ([...filterEl.options].some(o => o.value === currentVal)) {
        filterEl.value = currentVal;
    } else {
        filterEl.value = 'all';
    }
}

let historyLimit = 50;
const expandedGroups = new Set();
document.getElementById('history-filter').addEventListener('change', () => { historyLimit = 50; renderHistory(); });
document.getElementById('history-more').addEventListener('click', () => { historyLimit += 50; renderHistory(); });

function renderCategories(selectElement, type) {
    if (selectElement) {
        const previousValue = selectElement.value;
        selectElement.innerHTML = '';
        if (type !== 'transfer') {
            (categories[type] || []).forEach(cat => {
                const option = document.createElement('option');
                option.value = cat.id;
                option.innerText = `${cat.icon} ${cat.name}`;
                selectElement.appendChild(option);
            });
        }
        if ([...selectElement.options].some(o => o.value === previousValue)) selectElement.value = previousValue;
    }
    syncCategoryButtons();
    renderHistoryFilter();
}

function getHSLColor(hue) {
    return `hsl(${hue}, 100%, 45%)`;
}

function updatePreviewColor() {
    const styles = getStyleForColor(selectedColor);
    catPreviewIcon.style.backgroundColor = styles.bg;
    catPreviewIcon.style.color = selectedColor;
    catPreviewIcon.style.border = styles.border;
}

hueSlider.addEventListener('input', (e) => {
    selectedColor = getHSLColor(e.target.value);
    updatePreviewColor();
    document.querySelectorAll('.color-swatch').forEach(s => s.classList.remove('selected'));
});

newCatIconInput.addEventListener('input', (e) => {
    catPreviewIcon.innerText = e.target.value || '📌';
});

function renderRecentColors() {
    const palette = document.getElementById('recent-colors-palette');
    palette.innerHTML = '';
    recentColors.forEach(color => {
        const swatch = document.createElement('div');
        swatch.className = 'color-swatch' + (color === selectedColor ? ' selected' : '');
        
        swatch.style.backgroundColor = color;
        swatch.addEventListener('click', () => {
            selectedColor = color;
            updatePreviewColor();
            
            if (color.startsWith('hsl')) {
                const hueMatch = color.match(/\d+/);
                if (hueMatch) hueSlider.value = hueMatch[0];
            }
            
            document.querySelectorAll('.color-swatch').forEach(s => s.classList.remove('selected'));
            swatch.classList.add('selected');
        });
        palette.appendChild(swatch);
    });
}

let editingAccountId = null;
const accountModal = document.getElementById('account-modal');
const accountNameInput = document.getElementById('account-name-input');
const deleteAccountBtn = document.getElementById('delete-account-btn');

window.openAccountModal = function(id = null) {
    editingAccountId = id;
    if (id) {
        const acc = accounts.find(a => a.id === id);
        document.getElementById('account-modal-title').innerText = 'Настройки счета';
        accountNameInput.value = acc.name;
        document.getElementById('account-analytics').checked = acc.includeInAnalytics !== false;
        deleteAccountBtn.hidden = false;
    } else {
        document.getElementById('account-modal-title').innerText = 'Новый счет';
        accountNameInput.value = '';
        document.getElementById('account-analytics').checked = true;
        deleteAccountBtn.hidden = true;
    }
    accountModal.style.display = 'flex';
};

document.getElementById('cancel-account-btn').addEventListener('click', () => accountModal.style.display = 'none');

document.getElementById('delete-account-btn').addEventListener('click', () => {
    if (!accounts.some(a => a.id === editingAccountId)) return;
    if (confirm('Удалить этот счет? Транзакции останутся в истории, но будут числиться за удаленным счетом.')) {
        const excluded = accounts.find(a => a.id === editingAccountId)?.includeInAnalytics === false;
        if (!persistChanges({ accounts: accounts.filter(a => a.id !== editingAccountId),
            transactions: excluded ? transactions.map(t => t.from === editingAccountId ? { ...t, includeInAnalytics: false } : t) : transactions })) return;
        renderAccountSelects();
        updateUI();
        accountModal.style.display = 'none';
    }
});

document.getElementById('save-account-btn').addEventListener('click', () => {
    const name = accountNameInput.value.trim();
    if (!name) return;
    const includeInAnalytics = document.getElementById('account-analytics').checked;
    
    const nextAccounts = editingAccountId
        ? accounts.map(a => a.id === editingAccountId ? { ...a, name, includeInAnalytics } : a)
        : [...accounts, { id: FinanceData.id('acc'), name, baseBalance: 0, includeInAnalytics }];
    if (!persistChanges({ accounts: nextAccounts })) return;
    renderAccountSelects();
    updateUI();
    accountModal.style.display = 'none';
});

const categoryModal = document.getElementById('category-modal');
const categoryPicker = document.getElementById('category-picker-modal');
const deleteCategoryButton = document.getElementById('delete-cat-btn');
let categoryPickerTarget = null;
let categoryPickerType = 'expense';
let categoryEditor = null;
let categoryReturnFocus = null;

function syncCategoryButtons() {
    for (const [selectId, buttonId] of [['category-select', 'category-picker-btn'], ['edit-category-select', 'edit-category-picker-btn']]) {
        const select = document.getElementById(selectId);
        document.getElementById(buttonId).textContent = select.selectedOptions[0]?.textContent || 'Выберите категорию';
    }
}

function openCategoryPicker(select, type) {
    if (type === 'transfer') return;
    categoryPickerTarget = select;
    categoryPickerType = type;
    categoryReturnFocus = document.activeElement;
    renderCategoryPicker();
    categoryPicker.style.display = 'flex';
    (categoryPicker.querySelector('.category-choice[aria-pressed="true"]') || categoryPicker.querySelector('button')).focus();
}
function closeCategoryPicker() {
    categoryPicker.style.display = 'none';
    categoryReturnFocus?.focus();
}
function renderCategoryPicker() {
    const list = document.getElementById('category-picker-list');
    list.replaceChildren();
    document.getElementById('category-picker-title').textContent = categoryPickerType === 'income' ? 'Категории доходов' : 'Категории расходов';
    for (const cat of categories[categoryPickerType] || []) {
        const choose = document.createElement('button');
        choose.type = 'button';
        choose.className = 'category-choice';
        choose.dataset.categoryId = cat.id;
        choose.setAttribute('aria-keyshortcuts', 'F2');
        choose.setAttribute('aria-pressed', String(categoryPickerTarget.value === cat.id));
        const icon = document.createElement('span');
        icon.className = 'cat-icon';
        icon.textContent = cat.icon;
        const style = getStyleForColor(cat.color);
        icon.style.backgroundColor = style.bg;
        icon.style.border = style.border;
        const name = document.createElement('span');
        name.className = 'category-choice-name';
        name.textContent = cat.name;
        choose.append(icon, name);
        choose.addEventListener('keydown', event => {
            if (event.key !== 'F2') return;
            event.preventDefault();
            openCategoryEditor(categoryPickerType, cat.id, true);
        });
        let timer = null, held = false, start = null;
        const cancelHold = () => { clearTimeout(timer); timer = null; };
        choose.addEventListener('pointerdown', e => {
            cancelHold();
            held = false;
            if (!e.isPrimary || e.button !== 0) return;
            start = { x: e.clientX, y: e.clientY };
            timer = setTimeout(() => {
                held = true;
                openCategoryEditor(categoryPickerType, cat.id, true);
            }, 550);
        });
        choose.addEventListener('pointermove', e => {
            if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) cancelHold();
        });
        for (const event of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture', 'blur']) choose.addEventListener(event, cancelHold);
        choose.addEventListener('contextmenu', e => e.preventDefault());
        choose.onclick = e => {
            cancelHold();
            if (held) { e.preventDefault(); held = false; return; }
            categoryPickerTarget.value = cat.id;
            syncCategoryButtons();
            closeCategoryPicker();
        };
        list.appendChild(choose);
    }
    if (!list.children.length) {
        const empty = document.createElement('p');
        empty.className = 'category-picker-hint';
        empty.textContent = 'Категорий пока нет. Нажмите «Новая», чтобы создать первую.';
        list.appendChild(empty);
    }
}

function colorHue(color) {
    if (color.startsWith('hsl')) return Number(color.match(/[\d.]+/)?.[0] || 0);
    let rgb;
    if (color.startsWith('#')) {
        let hex = color.slice(1);
        if (hex.length === 3) hex = [...hex].map(c => c + c).join('');
        rgb = [0, 2, 4].map(offset => parseInt(hex.slice(offset, offset + 2), 16) / 255);
    } else rgb = (color.match(/[\d.]+/g) || []).slice(0, 3).map(n => Number(n) / 255);
    const [r, g, b] = rgb;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min;
    if (!delta || !Number.isFinite(delta)) return 0;
    const hue = max === r ? (g - b) / delta : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
    return Math.round((hue * 60 + 360) % 360);
}
function openCategoryEditor(type, id = null, fromPicker = false) {
    if (type === 'transfer') return;
    const cat = (categories[type] || []).find(c => c.id === id);
    if (id && !cat) return;
    categoryEditor = { type, id, fromPicker, focus: document.activeElement };
    categoryPicker.style.display = 'none';
    document.getElementById('category-modal-title').textContent = cat ? 'Редактировать категорию' : 'Новая категория';
    document.getElementById('save-cat-btn').textContent = cat ? 'Сохранить' : 'Создать';
    deleteCategoryButton.hidden = !cat;
    newCatIconInput.value = cat?.icon || '';
    document.getElementById('new-cat-name').value = cat?.name || '';
    catPreviewIcon.textContent = cat?.icon || '📌';
    selectedColor = cat?.color || getHSLColor(hueSlider.value);
    hueSlider.value = colorHue(selectedColor);
    updatePreviewColor();
    renderRecentColors();
    categoryModal.style.display = 'flex';
    // Focus a button so opening the editor on a phone does not raise the keyboard.
    document.getElementById('cancel-cat-btn').focus();
}
function closeCategoryEditor() {
    const editor = categoryEditor;
    categoryModal.style.display = 'none';
    categoryEditor = null;
    if (editor?.fromPicker) {
        renderCategoryPicker();
        categoryPicker.style.display = 'flex';
        const item = [...categoryPicker.querySelectorAll('.category-choice')].find(button => button.dataset.categoryId === editor.id);
        (item || categoryPicker.querySelector('button')).focus();
    } else editor?.focus?.focus();
}

document.getElementById('category-picker-btn').onclick = () => openCategoryPicker(categorySelect, currentType);
document.getElementById('edit-category-picker-btn').onclick = () => {
    const tx = transactions.find(t => t.id === editingTxId);
    if (tx) openCategoryPicker(document.getElementById('edit-category-select'), tx.type);
};
document.getElementById('close-category-picker').onclick = closeCategoryPicker;
document.getElementById('picker-add-category').onclick = () => openCategoryEditor(categoryPickerType, null, true);
document.getElementById('cancel-cat-btn').onclick = closeCategoryEditor;
categoryPicker.addEventListener('click', e => { if (e.target === categoryPicker) closeCategoryPicker(); });
document.addEventListener('keydown', e => {
    const modal = categoryModal.style.display === 'flex' ? categoryModal : categoryPicker.style.display === 'flex' ? categoryPicker : null;
    if (!modal) return;
    if (e.key === 'Escape') {
        e.preventDefault();
        if (modal === categoryModal) closeCategoryEditor(); else closeCategoryPicker();
    } else if (e.key === 'Tab') {
        const controls = [...modal.querySelectorAll('button, input')].filter(el => !el.disabled && el.getClientRects().length);
        const first = controls[0], last = controls[controls.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
});

function refreshCategorySelections() {
    renderCategories(categorySelect, currentType);
    const editingTransaction = transactions.find(tx => tx.id === editingTxId);
    if (editingTransaction && editModal.style.display === 'flex') {
        const select = editCategorySelect;
        const previous = select.value;
        renderCategories(select, editingTransaction.type);
        selectHistoricalValue(select, previous, 'Удалённая категория');
    }
}

deleteCategoryButton.addEventListener('click', () => {
    if (!categoryEditor?.id) return;
    const { type, id } = categoryEditor;
    const cat = categories[type].find(item => item.id === id);
    if (!cat || !confirm(`Удалить категорию «${cat.name}»? Операции останутся в истории.`)) return;
    if (!persistChanges({ categories: { ...categories, [type]: categories[type].filter(item => item.id !== id) } })) return;
    refreshCategorySelections();
    syncCategoryButtons();
    updateUI();
    closeCategoryEditor();
});

document.getElementById('save-cat-btn').addEventListener('click', () => {
    if (!categoryEditor) return;
    const { type, id, fromPicker } = categoryEditor;
    const icon = newCatIconInput.value.trim() || '📌';
    const name = document.getElementById('new-cat-name').value.trim();
    if (!name) { document.getElementById('new-cat-name').focus(); return; }
    const category = { id: id || FinanceData.id('cat'), name, icon, color: selectedColor };
    const updated = id ? categories[type].map(cat => cat.id === id ? category : cat) : [...categories[type], category];
    if (!persistChanges({
        categories: { ...categories, [type]: updated },
        recentColors: [selectedColor, ...recentColors.filter(c => c !== selectedColor)].slice(0, 5)
    })) return;
    refreshCategorySelections();
    if (!id) (fromPicker ? categoryPickerTarget : categorySelect).value = category.id;
    syncCategoryButtons();
    renderRecentColors();
    updateUI();
    closeCategoryEditor();
});

form.addEventListener('submit', (e) => {
    e.preventDefault();
    const amount = FinanceData.parseMoney(document.getElementById('amount').value);

    const tx = {
        id: FinanceData.id('tx'),
        type: currentType,
        amount: amount,
        from: document.getElementById('from-account').value,
        to: currentType === 'transfer' ? document.getElementById('to-account').value : null,
        categoryId: currentType !== 'transfer' ? categorySelect.value : null,
        comment: document.getElementById('comment').value,
        date: dateInput.value
    };

    const error = validateTransaction(tx);
    if (error) return alert(error);
    if (!persistChanges({ transactions: [tx, ...transactions] })) return;
    
    document.getElementById('amount').value = '';
    document.getElementById('comment').value = '';
    updateUI();
});

const balanceDialog = document.getElementById('balance-dialog');
const balanceInput = document.getElementById('balance-input');
const balanceError = document.getElementById('balance-error');
let editingBalanceId = null;

function resetBalanceError() {
    balanceError.hidden = true;
    balanceInput.removeAttribute('aria-invalid');
}

function showBalanceError(message) {
    balanceError.textContent = message;
    balanceError.hidden = false;
}

function editBalance(id) {
    const acc = accounts.find(a => a.id === id);
    if (!acc || balanceDialog.open) return;
    editingBalanceId = id;
    const formattedBalance = FinanceData.formatCents(calculateBalanceCents()[id]);
    document.getElementById('balance-account-name').textContent = acc.name;
    document.getElementById('balance-current').textContent = formattedBalance + ' ₽';
    balanceInput.value = formattedBalance;
    resetBalanceError();
    balanceDialog.showModal();
}

balanceInput.addEventListener('focus', () => balanceInput.select());
balanceInput.addEventListener('input', resetBalanceError);
document.getElementById('balance-cancel').addEventListener('click', () => balanceDialog.close());
balanceDialog.addEventListener('close', () => {
    if (balanceDialog.open) return;
    const trigger = [...document.querySelectorAll('[data-action="balance"]')]
        .find(button => button.dataset.accountId === editingBalanceId);
    editingBalanceId = null;
    trigger?.focus({ preventScroll: true });
});
document.getElementById('balance-form').addEventListener('submit', event => {
    event.preventDefault();
    const acc = accounts.find(a => a.id === editingBalanceId);
    if (!acc || !balanceDialog.open) return;
    const value = FinanceData.parseMoney(balanceInput.value);
    if (value === null) {
        balanceInput.setAttribute('aria-invalid', 'true');
        showBalanceError('Введите сумму с точностью до копеек, например 1 000,50.');
        balanceInput.focus();
        return;
    }
    const currentBalance = calculateBalanceCents()[acc.id];
    const baseBalance = (cents(acc.baseBalance) + cents(value) - currentBalance) / 100;
    if (!persistChanges({ accounts: accounts.map(a => a.id === acc.id ? { ...a, baseBalance } : a) }, false, showBalanceError)) return;
    balanceDialog.close();
    updateUI();
});

window.toggleVisibility = function(id, event) {
    event.stopPropagation();
    if (!persistChanges({ visibility: { ...visibility, [id]: visibility[id] === false } })) return;
    updateUI();
};

function calculateBalanceCents() {
    let balances = Object.create(null);
    accounts.forEach(a => balances[a.id] = cents(a.baseBalance));
    transactions.forEach(tx => {
        if (tx.type === 'income' && balances[tx.from] !== undefined) balances[tx.from] += cents(tx.amount);
        else if (tx.type === 'expense' && balances[tx.from] !== undefined) balances[tx.from] -= cents(tx.amount);
        else if (tx.type === 'transfer') {
            if (balances[tx.from] !== undefined) balances[tx.from] -= cents(tx.amount);
            if (balances[tx.to] !== undefined) balances[tx.to] += cents(tx.amount);
        }
    });
    return balances;
}

function renderAccountsList() {
    const container = document.getElementById('accounts-list');
    container.innerHTML = '';
    const balances = calculateBalanceCents();
    if (!accounts.length) {
        const hint = document.createElement('p');
        hint.className = 'accounts-empty';
        hint.textContent = 'Добавьте счёт, чтобы записывать новые расходы и доходы.';
        container.appendChild(hint);
    }
    form.querySelector('[type="submit"]').disabled = accounts.length === 0;
    
    accounts.forEach(acc => {
        const balance = FinanceData.formatCents(balances[acc.id]);
        const isVisible = visibility[acc.id] !== false; 
        
        const accDiv = document.createElement('div');
        accDiv.className = 'account';
        
        accDiv.innerHTML = `
            <span data-action="account" style="flex:1; cursor:pointer;">${escapeHTML(acc.name)}</span>
            <div class="balance-container">
                <div class="eye-icon${isVisible ? ' eye-icon-open' : ''}" data-action="visibility">
                    ${isVisible ? eyeOpenSVG : eyeClosedSVG}
                </div>
                <button type="button" class="account-balance-btn" data-action="balance" aria-haspopup="dialog" aria-controls="balance-dialog">
                    <span class="amount ${isVisible ? '' : 'blur-text'}">${balance}</span>
                    <span class="currency">₽</span>
                </button>
            </div>
        `;
        accDiv.querySelector('[data-action="account"]').onclick = () => openAccountModal(acc.id);
        accDiv.querySelector('[data-action="visibility"]').onclick = event => toggleVisibility(acc.id, event);
        const balanceButton = accDiv.querySelector('[data-action="balance"]');
        balanceButton.dataset.accountId = acc.id;
        balanceButton.setAttribute('aria-label', `Изменить баланс счёта «${acc.name}»${isVisible ? `, ${balance} ₽` : ''}`);
        balanceButton.onclick = () => editBalance(acc.id);
        container.appendChild(accDiv);
    });
    
    const addDiv = document.createElement('div');
    addDiv.className = 'account add-account';
    addDiv.innerText = '+ Добавить счет';
    addDiv.onclick = () => openAccountModal();
    container.appendChild(addDiv);
}

function updateUI() {
    renderAccountsList();
    renderHistory();
    if (currentView === 'analytics') updateAnalytics();
}

const daysOfWeek = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];

function getRelativeDateStr(dateStr) {
    if (!dateStr) return '';
    
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    const [y, m, d] = dateStr.split('-');
    const txD = new Date(y, m - 1, d);
    
    const diffTime = today - txD;
    const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));
    
    const dayName = daysOfWeek[txD.getDay()];
    const formattedDate = `${d}.${m}`;
    
    if (diffDays === 0) return `Сегодня, ${formattedDate}, ${dayName}`;
    if (diffDays === 1) return `Вчера, ${formattedDate}, ${dayName}`;
    if (diffDays === 2) return `Позавчера, ${formattedDate}, ${dayName}`;
    
    return `${formattedDate}, ${dayName}`;
}

function hexToRgbaStr(hex, alpha) {
    let r = 0, g = 0, b = 0;
    if (hex.length == 4) {
      r = parseInt(hex[1] + hex[1], 16);
      g = parseInt(hex[2] + hex[2], 16);
      b = parseInt(hex[3] + hex[3], 16);
    } else if (hex.length == 7) {
      r = parseInt(hex.substring(1, 3), 16);
      g = parseInt(hex.substring(3, 5), 16);
      b = parseInt(hex.substring(5, 7), 16);
    }
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function getStyleForColor(colorStr) {
    const translucent = alpha => {
        if (colorStr.startsWith('#')) return hexToRgbaStr(colorStr, alpha);
        const match = colorStr.match(/^(hsl|rgb)a?\(([^)]+)\)$/i);
        if (match) return `${match[1]}a(${match[2].split(',').slice(0, 3).join(',')}, ${alpha})`;
        return '#eee';
    };
    return { bg: translucent(0.2), border: `1px solid ${translucent(0.5)}` };
}

function getTxWord(n) {
    if (n % 10 === 1 && n % 100 !== 11) return 'запись';
    if ([2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100)) return 'записи';
    return 'записей';
}

function renderHistory() {
    const list = document.getElementById('history-list');
    list.innerHTML = '';
    
    const filterVal = document.getElementById('history-filter').value;
    
    let filteredTx = transactions.filter(tx => {
        if (filterVal === 'all') return true;
        if (filterVal === 'transfer') return tx.type === 'transfer';
        return tx.categoryId === filterVal;
    });

    let groupedObj = Object.create(null);
    filteredTx.forEach(tx => {
        const key = JSON.stringify([tx.date, tx.type, tx.categoryId, tx.from, tx.to]);
        if (!groupedObj[key]) {
            groupedObj[key] = {
                ...tx,
                groupKey: key,
                count: 1,
                includedCount: isIncludedInAnalytics(tx) ? 1 : 0,
                originalIds: [tx.id]
            };
        } else {
            groupedObj[key].amount = (cents(groupedObj[key].amount) + cents(tx.amount)) / 100;
            groupedObj[key].count += 1;
            groupedObj[key].includedCount += isIncludedInAnalytics(tx) ? 1 : 0;
            groupedObj[key].originalIds.push(tx.id);
        }
    });

    const sortedTx = Object.values(groupedObj).sort((a, b) => {
        if (a.date !== b.date) {
            return new Date(b.date) - new Date(a.date);
        }
        // The array is newest-first; stable sorting preserves addition order within a day.
        return 0;
    });

    let currentDateStr = null;
    
    document.getElementById('history-more').hidden = sortedTx.length <= historyLimit;
    const visibleRows = sortedTx.slice(0, historyLimit).flatMap(group => [group,
        ...(expandedGroups.has(group.groupKey) && group.count > 1
            ? filteredTx.filter(tx => group.originalIds.includes(tx.id)).map(tx => ({ ...tx, count: 1, originalIds: [tx.id], isChild: true }))
            : [])]);
    visibleRows.forEach(tx => {
        if (tx.date !== currentDateStr) {
            currentDateStr = tx.date;
            const headerLi = document.createElement('li');
            headerLi.className = 'date-header';
            headerLi.innerText = getRelativeDateStr(tx.date);
            list.appendChild(headerLi);
        }

        const li = document.createElement('li');
        li.className = 'tx-item';
        
        if (tx.isChild) li.classList.add('tx-child');
        li.tabIndex = 0;
        li.setAttribute('role', 'button');
        if (tx.count === 1) {
            li.onclick = () => openEditModal(tx.originalIds[0]);
        } else {
            const expanded = expandedGroups.has(tx.groupKey);
            li.setAttribute('aria-expanded', String(expanded));
            li.onclick = () => {
                if (expanded) expandedGroups.delete(tx.groupKey);
                else expandedGroups.add(tx.groupKey);
                renderHistory();
            };
        }
        li.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); li.click(); } };

        let cat = { name: 'Перевод', icon: '🔄', color: '#8E8E93' };
        if (tx.type !== 'transfer') {
            cat = (categories[tx.type] || []).find(c => c.id === tx.categoryId) || { name: 'Удалено', icon: '❓', color: '#8E8E93' };
        }
        
        let amountText = tx.type === 'expense' ? `-${money(tx.amount)} ₽` : tx.type === 'income' ? `+${money(tx.amount)} ₽` : `${money(tx.amount)} ₽`;
        let amountClass = tx.type === 'income' ? 'tx-income' : 'tx-expense';
        
        let accInfo = tx.type === 'transfer' 
            ? `Из ${getAccountName(tx.from)} в ${getAccountName(tx.to)}` 
            : `${getAccountName(tx.from)}`;
        
        let details = accInfo;
        if (tx.count > 1) {
            details += ` • ${tx.count} ${getTxWord(tx.count)} ${expandedGroups.has(tx.groupKey) ? '▴' : '▾'}`;
        } else if (tx.comment) {
            details += ` • ${tx.comment}`;
        }
        if (tx.type !== 'transfer' && (tx.count === 1
            ? !isIncludedInAnalytics(tx)
            : tx.includedCount === 0)) {
            details += ' • Не в аналитике';
        }

        const styles = getStyleForColor(cat.color);

        li.innerHTML = `
            <div class="cat-icon" style="background-color: ${styles.bg}; color: ${cat.color}; border: ${styles.border}">
                ${escapeHTML(cat.icon)}
            </div>
            <div class="tx-info">
                <div class="tx-header">
                    <span>${escapeHTML(cat.name)}</span>
                    <span class="${amountClass}">${amountText}</span>
                </div>
                <div class="tx-details">${escapeHTML(details)}</div>
            </div>
        `;
        list.appendChild(li);
    });
}

function analyticsDateRange(period = analyticsPeriod) {
    return period.start ? period : analyticsRangeForDate(period.kind, new Date());
}

function analyticsRangeForDate(kind, date) {
    if (kind === 'month') return calendarPeriodRange(date.getFullYear(), date.getMonth());
    if (kind === 'year') return calendarPeriodRange(date.getFullYear());
    const start = new Date(date);
    const end = new Date(date);
    if (kind === 'week') {
        start.setDate(date.getDate() - (date.getDay() || 7) + 1);
        end.setTime(start.getTime());
        end.setDate(start.getDate() + 6);
    }
    return { start: localDateString(start), end: localDateString(end) };
}

function fitWeekLabel() {
    const available = periodLines.clientWidth;
    if (!periodLabel.classList.contains('analytics-week-label') || !available) return;
    const probe = document.createElement('span');
    probe.className = 'analytics-week-measure';
    probe.setAttribute('aria-hidden', 'true');
    const dates = Array.from({ length: 12 }, (_, i) => dayLabel.format(new Date(2028, i, 28)));
    for (const text of [...dates, periodDash.textContent]) {
        const sample = document.createElement('span');
        sample.textContent = text;
        probe.append(sample);
    }
    periodLines.append(probe);
    const baseSize = parseFloat(getComputedStyle(probe).fontSize);
    const gap = parseFloat(getComputedStyle(periodLines).columnGap);
    // Fit the longest date in either column so stepping through weeks keeps a stable size.
    const scale = (available - 2 * gap - 4) / (2 * probe.offsetWidth + probe.lastElementChild.offsetWidth);
    probe.remove();
    periodLines.style.setProperty('--week-label-size', `${baseSize * Math.min(1, scale)}px`);
}

function updatePeriodLabel(start, end) {
    const kind = analyticsPeriod.kind;
    analyticsCalendar.setAttribute('aria-pressed', String(kind === 'custom'));
    for (const button of periodTabs) {
        const active = kind === button.dataset.period;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
    }
    const firstDay = dateFromString(start);
    for (const button of periodSteps) {
        button.hidden = kind === 'custom';
        if (button.hidden) continue;
        const step = Number(button.dataset.periodStep);
        const next = shiftedAnalyticsRange(kind, start, step);
        button.setAttribute('aria-label', periodStepLabels[kind][step > 0 ? 1 : 0]);
        button.disabled = !FinanceData.validDate(next.start) || !FinanceData.validDate(next.end);
    }
    const isWeek = kind === 'week';
    const isCustomRange = kind === 'custom' && start !== end;
    let label = dayLabel.format(firstDay);
    let detail = start.slice(0, 4);
    if (kind === 'month') label = monthName.format(firstDay);
    else if (kind === 'year') {
        label = detail;
        detail = '';
    } else if (isCustomRange) {
        label += ' ' + detail;
        detail = `— ${dayLabel.format(dateFromString(end))} ${end.slice(0, 4)}`;
    }
    const wasWeek = periodLabel.classList.contains('analytics-week-label');
    periodLabel.classList.toggle('analytics-range-label', isCustomRange);
    periodLabel.classList.toggle('analytics-week-label', isWeek);
    if (periodText.textContent !== label) periodText.textContent = label;
    if (periodDetail.textContent !== detail) periodDetail.textContent = detail;
    periodDetail.hidden = !detail;
    const endText = isWeek ? dayLabel.format(dateFromString(end)) : '';
    const endYear = isWeek ? end.slice(0, 4) : '';
    if (periodEndText.textContent !== endText) periodEndText.textContent = endText;
    if (periodEndYear.textContent !== endYear) periodEndYear.textContent = endYear;
    periodDash.hidden = periodEndText.hidden = periodEndYear.hidden = !isWeek;
    if (isWeek && !wasWeek) fitWeekLabel();
    updateSliders();
}

document.getElementById('analytics-cat-filter').addEventListener('change', updateAnalytics);
document.getElementById('analytics-sort').addEventListener('change', updateAnalytics);

let lastIsSingleCat = null;
let analyticsOtherOpen = false;
let analyticsTrendOpen = false;

function isIncludedInAnalytics(tx) {
    return tx.includeInAnalytics !== false && accounts.find(a => a.id === tx.from)?.includeInAnalytics !== false;
}

function updateAnalytics() {
    const { start, end } = analyticsDateRange();
    updatePeriodLabel(start, end);
    const catFilterEl = document.getElementById('analytics-cat-filter');
    const sortEl = document.getElementById('analytics-sort');
    const otherButton = document.getElementById('analytics-chart-other');
    const typeCats = categories[analyticsType] || [];
    const included = transactions.filter(t => t.type === analyticsType && isIncludedInAnalytics(t));
    const periodTxs = included.filter(t => t.date >= start && t.date <= end);

    const catSums = new Map();
    for (const tx of periodTxs) catSums.set(tx.categoryId, (catSums.get(tx.categoryId) ?? 0) + cents(tx.amount));
    const total = [...catSums.values()].reduce((sum, amount) => sum + amount, 0);
    const chartData = [...catSums].map(([id, amount]) => {
        const cat = typeCats.find(c => c.id === id) || { name: 'Удалено', icon: '❓', color: '#8E8E93', id };
        return { ...cat, amount: amount / 100 };
    }).sort((a, b) => b.amount - a.amount);
    const primary = chartData.filter(item => BudgetChart.labelFits(catSums.get(item.id) / total));
    const grouped = chartData.slice(primary.length);
    const groupedIds = new Set(grouped.map(item => item.id));

    const oldCatVal = catFilterEl.value;
    const wasOtherOverview = catFilterEl.selectedOptions[0]?.dataset.group === 'other';
    const wasOtherOpen = analyticsOtherOpen;
    const keepOtherOpen = analyticsOtherOpen && oldCatVal !== 'all';
    analyticsOtherOpen = grouped.length > 0 && (wasOtherOverview || keepOtherOpen || groupedIds.has(oldCatVal));
    const otherTotal = grouped.reduce((sum, item) => sum + catSums.get(item.id), 0);
    const scopeTotal = analyticsOtherOpen ? otherTotal : total;
    catFilterEl.replaceChildren(new Option('Все категории', 'all'));
    const filterCats = [...typeCats];
    const knownIds = new Set(filterCats.map(c => c.id));
    included.forEach(t => {
        if (!knownIds.has(t.categoryId)) {
            knownIds.add(t.categoryId);
            filterCats.push({ id: t.categoryId, name: 'Удалённая категория', icon: '❓' });
        }
    });
    for (const cat of filterCats) {
        if (!analyticsOtherOpen || groupedIds.has(cat.id)) {
            catFilterEl.add(new Option(`${cat.icon} ${cat.name}`, cat.id));
        }
    }
    let otherId = 'chart-other';
    while (knownIds.has(otherId)) otherId += '-';
    if (grouped.length) {
        const option = new Option(analyticsOtherOpen ? 'Все из «Другого»' : 'Другое', otherId);
        option.dataset.group = 'other';
        catFilterEl.add(option);
    }
    if (analyticsOtherOpen) {
        catFilterEl.value = !wasOtherOverview && groupedIds.has(oldCatVal) ? oldCatVal : otherId;
    } else {
        catFilterEl.value = !wasOtherOverview && knownIds.has(oldCatVal) ? oldCatVal : 'all';
    }

    const catFilterVal = catFilterEl.value;
    const isSingleCat = catFilterVal !== 'all' && catFilterVal !== otherId;

    if (lastIsSingleCat !== isSingleCat) {
        const oldSort = sortEl.value;
        sortEl.innerHTML = `
            <option value="desc">Сначала большие</option>
            <option value="asc">Сначала маленькие</option>
            ${isSingleCat ? '<option value="date-desc">Сначала новые</option>' : ''}
        `;
        if ([...sortEl.options].some(o => o.value === oldSort)) sortEl.value = oldSort;
        else sortEl.value = 'desc';
        lastIsSingleCat = isSingleCat;
    }

    const sortVal = sortEl.value;

    const getCatName = (id) => {
        const c = typeCats.find(c => c.id === id);
        return c ? c.name : 'Удалено';
    };

    const scopeTxs = analyticsOtherOpen ? periodTxs.filter(t => groupedIds.has(t.categoryId)) : periodTxs;
    const statsTxs = isSingleCat ? scopeTxs.filter(t => t.categoryId === catFilterVal) : scopeTxs;
    let sMaxTx = null;
    let sMinTx = null;
    let sFreqCounts = Object.create(null);
    
    statsTxs.forEach(t => {
        if (!sMaxTx || t.amount > sMaxTx.amount) sMaxTx = t;
        if (!sMinTx || t.amount < sMinTx.amount) sMinTx = t;
        sFreqCounts[t.categoryId] = (sFreqCounts[t.categoryId] || 0) + 1;
    });

    let mostFreqCatId = null;
    let maxFreq = 0;
    for (const [catId, count] of Object.entries(sFreqCounts)) {
        if (count > maxFreq) {
            maxFreq = count;
            mostFreqCatId = catId;
        }
    }

    document.getElementById('analytics-total-sum').innerText = chartRubles(scopeTotal);
    document.getElementById('analytics-chart-scope').hidden = !analyticsOtherOpen;
    chartCenterBack.disabled = !analyticsOtherOpen;
    if (analyticsOtherOpen) {
        chartCenterBack.setAttribute('aria-label', 'Вернуться к общей диаграмме');
        chartCenterBack.setAttribute('aria-describedby', 'analytics-total-sum analytics-total-currency');
    } else {
        chartCenterBack.removeAttribute('aria-label');
        chartCenterBack.removeAttribute('aria-describedby');
    }
    fitChartAmount();
    document.getElementById('stat-max').innerText = sMaxTx ? money(sMaxTx.amount) + ' ₽' : '-';
    document.getElementById('stat-max-cat').innerText = sMaxTx ? getCatName(sMaxTx.categoryId) : '';
    document.getElementById('stat-min').innerText = sMinTx ? money(sMinTx.amount) + ' ₽' : '-';
    document.getElementById('stat-min-cat').innerText = sMinTx ? getCatName(sMinTx.categoryId) : '';
    document.getElementById('stat-freq').innerText = mostFreqCatId !== null ? getCatName(mostFreqCatId) : '-';
    document.getElementById('stat-freq-count').innerText = maxFreq > 0 ? `${maxFreq} ${getTxWord(maxFreq)}` : '';

    const sectors = analyticsOtherOpen ? grouped : [...primary];
    if (!analyticsOtherOpen && otherTotal) {
        sectors.push({ id: otherId, name: 'Другое', icon: '🗂️', color: '#a4a4ad', amount: otherTotal / 100 });
    }
    otherButton.hidden = !otherTotal;
    otherButton.setAttribute('aria-pressed', String(analyticsOtherOpen));
    chartOtherText.textContent = otherTotal ? `Другое · ${BudgetChart.percentLabel(otherTotal / total)} · ${chartRubles(otherTotal)} ₽` : '';
    fitOtherButton();
    otherButton.onclick = () => selectChartCategory(analyticsOtherOpen ? 'all' : otherId);
    const selectedId = isSingleCat ? catFilterVal : 'all';
    if (analyticsTrendOpen) {
        trend.update(sectors, scopeTotal, selectedId, {
            start, end, type: analyticsType, transactions: scopeTxs, expanded: analyticsOtherOpen,
            groupId: !analyticsOtherOpen && otherTotal ? otherId : null
        });
    } else {
        chart.update(sectors, scopeTotal / 100, selectedId, {
            key: `${analyticsType}:${start}:${end}`,
            groupId: otherTotal ? otherId : null,
            expanded: analyticsOtherOpen
        });
    }
    if (!analyticsTrendOpen && wasOtherOpen !== analyticsOtherOpen) {
        chartCenter.getAnimations?.().forEach(animation => animation.cancel());
        if (chart.scopeTransition) {
            chartCenter.animate?.(
                [{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }],
                { duration: 230, easing: 'ease-out' }
            );
        }
    }

    const listEl = document.getElementById('analytics-categories-list');
    listEl.innerHTML = '';

    if (!isSingleCat) {
        const detailData = [...(analyticsOtherOpen ? grouped : chartData)];
        if (sortVal === 'asc') detailData.sort((a, b) => a.amount - b.amount);
        const sharePrefix = analyticsType === 'income' ? 'Доля: ' : '';
        
        detailData.forEach(item => {
            const li = document.createElement('li');
            const styles = getStyleForColor(item.color);
            const label = BudgetChart.percentLabel(catSums.get(item.id) / scopeTotal);
            
            li.onclick = () => {
                catFilterEl.value = item.id;
                updateAnalytics();
            };
            
            li.innerHTML = `
                <div class="cat-icon" style="background-color: ${styles.bg}; color: ${item.color}; border: ${styles.border}">
                    ${escapeHTML(item.icon)}
                </div>
                <div class="tx-info">
                    <div class="tx-header">
                        <span>${escapeHTML(item.name)}</span>
                        <span style="color: #000;">${money(item.amount)} ₽</span>
                    </div>
                    <div class="tx-details">${sharePrefix}${escapeHTML(label)}</div>
                </div>
            `;
            listEl.appendChild(li);
        });
    } else {
        let sortedTxs = [...statsTxs];
        if (sortVal === 'asc') sortedTxs.sort((a, b) => a.amount - b.amount);
        else if (sortVal === 'desc') sortedTxs.sort((a, b) => b.amount - a.amount);
        else if (sortVal === 'date-desc') sortedTxs.sort((a, b) => new Date(b.date) - new Date(a.date));

        sortedTxs.forEach(tx => {
            const li = document.createElement('li');
            li.onclick = () => {
                switchView('main');
                openEditModal(tx.id);
            };

            const cat = typeCats.find(c => c.id === tx.categoryId) || { name: 'Удалено', icon: '❓', color: '#8E8E93' };
            const styles = getStyleForColor(cat.color);
            let amountText = tx.type === 'expense' ? `-${money(tx.amount)} ₽` : `+${money(tx.amount)} ₽`;
            let amountClass = tx.type === 'income' ? 'tx-income' : 'tx-expense';

            const [y, m, d] = tx.date.split('-');
            
            let details = `${getAccountName(tx.from)} • ${d}.${m}`;
            if (tx.comment) details += ` • ${tx.comment}`;

            li.innerHTML = `
                <div class="cat-icon" style="background-color: ${styles.bg}; color: ${cat.color}; border: ${styles.border}">
                    ${escapeHTML(cat.icon)}
                </div>
                <div class="tx-info">
                    <div class="tx-header">
                        <span>${escapeHTML(cat.name)}</span>
                        <span class="${amountClass}">${amountText}</span>
                    </div>
                    <div class="tx-details">${escapeHTML(details)}</div>
                </div>
            `;
            listEl.appendChild(li);
        });
    }
    
    if (listEl.innerHTML === '') {
        listEl.innerHTML = '<li style="justify-content: center; color: #8e8e93; font-size: 14px; cursor: default;">Нет данных за этот период</li>';
    }
}

function selectChartCategory(id) {
    const filter = document.getElementById('analytics-cat-filter');
    const overviewId = analyticsOtherOpen ? filter.querySelector('[data-group="other"]').value : 'all';
    filter.value = filter.value === id ? overviewId : id;
    updateAnalytics();
}
const chart = new BudgetChart(document.getElementById('analytics-chart'), selectChartCategory);
const chartCenterBack = document.getElementById('analytics-chart-center-back');
const chartCenter = chartCenterBack.parentElement;
const trend = new BudgetTrend(document.getElementById('analytics-trend'), selectChartCategory, updateAnalytics);
const chartViewButton = document.getElementById('analytics-chart-view');
const chartOtherText = document.getElementById('analytics-chart-other-text');

chartViewButton.addEventListener('click', () => {
    analyticsTrendOpen = !analyticsTrendOpen;
    chartViewButton.setAttribute('aria-pressed', String(analyticsTrendOpen));
    document.getElementById('analytics-ring').hidden = analyticsTrendOpen;
    trend.view.hidden = !analyticsTrendOpen;
    updateAnalytics();
});

function returnToChartOverview(event) {
    selectChartCategory('all');
    if (event.detail === 0) document.getElementById('analytics-chart-other').focus({ preventScroll: true });
}

chartCenterBack.addEventListener('click', returnToChartOverview);
trend.total.addEventListener('click', returnToChartOverview);

function fitChartAmount() {
    const available = chartCenter.clientWidth;
    if (!available) return;
    chartCenterBack.style.removeProperty('--chart-amount-size');
    const width = chartCenterBack.scrollWidth;
    if (width > available) {
        const fontSize = parseFloat(getComputedStyle(chartCenterBack).fontSize);
        chartCenterBack.style.setProperty('--chart-amount-size', `${fontSize * (available - 1) / width}px`);
    }
}

function fitOtherButton() {
    const button = chartOtherText.parentElement;
    const toolbar = button.parentElement;
    if (button.hidden || !toolbar.clientWidth) return;
    button.style.removeProperty('--chart-other-size');
    const style = getComputedStyle(button);
    const reserved = chartViewButton.offsetWidth + parseFloat(getComputedStyle(toolbar).columnGap);
    const maximum = toolbar.clientWidth - reserved;
    const dotWidth = parseFloat(getComputedStyle(button, '::before').flexBasis);
    const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + dotWidth + parseFloat(style.columnGap);
    const range = document.createRange();
    range.selectNodeContents(chartOtherText);
    const textWidth = range.getBoundingClientRect().width;
    const width = Math.min(maximum, Math.ceil(textWidth + padding + 2));
    const available = width - padding;
    if (available > 2 && textWidth > available - 1) {
        button.style.setProperty('--chart-other-size', `${parseFloat(style.fontSize) * (available - 2) / textWidth}px`);
    }
    button.style.setProperty('--chart-other-width', `${width}px`);
    button.style.setProperty('--chart-other-offset', `${Math.min(reserved, maximum - width) / 2}px`);
}

window.addEventListener('resize', fitChartAmount);
document.fonts?.ready.then(fitChartAmount);
window.addEventListener('resize', fitOtherButton);
document.fonts?.ready.then(fitOtherButton);
window.addEventListener('resize', fitWeekLabel);
document.fonts?.ready.then(fitWeekLabel);

const editModal = document.getElementById('edit-modal');
const editCategorySelect = document.getElementById('edit-category-select');

function selectHistoricalValue(select, value, label) {
    if (![...select.options].some(o => o.value === value)) select.add(new Option(label, value));
    select.value = value;
}
function openEditModal(id) {
    const tx = transactions.find(t => t.id === id);
    if (!tx) return;
    editingTxId = id;

    document.getElementById('edit-amount').value = tx.amount;
    document.getElementById('edit-date').value = tx.date;
    syncDateDisplay(document.getElementById('edit-date'));
    renderAccountSelects();
    selectHistoricalValue(document.getElementById('edit-from-account'), tx.from, 'Удалённый счёт');
    if (tx.type === 'transfer') selectHistoricalValue(document.getElementById('edit-to-account'), tx.to, 'Удалённый счёт');
    document.getElementById('edit-comment').value = tx.comment || '';
    document.getElementById('edit-analytics').checked = tx.includeInAnalytics !== false;
    document.getElementById('edit-analytics-wrap').hidden = tx.type === 'transfer';

    if (tx.type === 'transfer') {
        document.getElementById('edit-category-wrap').style.display = 'none';
        document.getElementById('edit-account-to-wrap').style.display = 'block';
        document.getElementById('edit-from-account-label').innerText = 'Откуда:';
    } else {
        document.getElementById('edit-category-wrap').style.display = 'block';
        document.getElementById('edit-account-to-wrap').style.display = 'none';
        document.getElementById('edit-from-account-label').innerText = tx.type === 'income' ? 'Куда:' : 'Откуда:';
        renderCategories(editCategorySelect, tx.type);
        selectHistoricalValue(editCategorySelect, tx.categoryId, 'Удалённая категория');
        syncCategoryButtons();
    }
    
    editModal.style.display = 'flex';
}

document.getElementById('cancel-edit-btn').addEventListener('click', () => editModal.style.display = 'none');

document.getElementById('delete-tx-btn').addEventListener('click', () => {
    if (!confirm('Удалить эту операцию?')) return;
    if (!persistChanges({ transactions: transactions.filter(t => t.id !== editingTxId) })) return;
    editModal.style.display = 'none';
    updateUI();
});

document.getElementById('save-edit-btn').addEventListener('click', () => {
    const original = transactions.find(t => t.id === editingTxId);
    if (!original) return;
    const tx = { ...original,
        amount: FinanceData.parseMoney(document.getElementById('edit-amount').value),
        date: document.getElementById('edit-date').value,
        from: document.getElementById('edit-from-account').value,
        comment: document.getElementById('edit-comment').value,
        includeInAnalytics: original.type === 'transfer' ? original.includeInAnalytics : document.getElementById('edit-analytics').checked
    };
    if (tx.type === 'transfer') tx.to = document.getElementById('edit-to-account').value;
    else tx.categoryId = editCategorySelect.value;
    const error = validateTransaction(tx, original);
    if (error) return alert(error);
    if (!persistChanges({ transactions: transactions.map(t => t.id === editingTxId ? tx : t) })) return;
    editModal.style.display = 'none';
    updateUI();
});

document.getElementById('download-backup-btn').addEventListener('click', () => {
    const now = new Date();
    const data = FinanceData.error ? FinanceData.recovery : { schemaVersion: 2, ...currentData() };
    const backup = { ...data, exportDate: now.toISOString() };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `budget_backup_${localDateString(now)}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
});

document.getElementById('import-file').addEventListener('change', async function(e) {
    const file = e.target.files[0];
    if (!file) return;
    try {
        const imported = FinanceData.normalize(JSON.parse((await file.text()).replace(/^\uFEFF/, '')));
        if (!confirm(`Заменить текущие данные резервной копией? В файле: ${imported.transactions.length} операций, ${imported.accounts.length} счетов, ${imported.wishlist.items.length} покупок в виш-листе.`)) return;
        if (!persistChanges(imported, true)) return;
        historyLimit = 50;
        expandedGroups.clear();
        document.querySelectorAll('.modal').forEach(modal => modal.style.display = 'none');
        document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
        window.WishlistUI?.render();
        renderCategories(categorySelect, currentType);
        renderAccountSelects();
        renderRecentColors();
        updateUI();
        alert('Данные успешно восстановлены!');
    } catch (error) {
        alert('Не удалось восстановить файл. Текущие данные не изменены.\n' + error.message);
    } finally {
        this.value = '';
    }
});

init();
